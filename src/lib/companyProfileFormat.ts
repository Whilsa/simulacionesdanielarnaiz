import React from 'react';

export type CompanyProfileFormatTag = 'b' | 'i' | 'u';

export interface FormatSelectionResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const VALID_TAGS: ReadonlySet<string> = new Set(['b', 'i', 'u']);
const MAX_FORMAT_NESTING_DEPTH = 8;

function getOpenTag(tag: CompanyProfileFormatTag): string {
  return `[[${tag}]]`;
}

function getCloseTag(tag: CompanyProfileFormatTag): string {
  return `[[/${tag}]]`;
}

/**
 * Finds the matching closing tag index for an opening tag located at `openPos`,
 * respecting same-tag nesting within [openPos, limit). Returns -1 if unclosed.
 */
function findMatchingCloseTagIndex(
  text: string,
  openPos: number,
  limit: number,
  tag: CompanyProfileFormatTag
): number {
  const openTag = getOpenTag(tag);
  const closeTag = getCloseTag(tag);
  let depth = 1;
  let scan = openPos + openTag.length;

  while (scan < limit) {
    const nextClose = text.indexOf(closeTag, scan);
    if (nextClose === -1 || nextClose >= limit) {
      return -1;
    }
    const nextOpen = text.indexOf(openTag, scan);
    if (nextOpen !== -1 && nextOpen < nextClose && nextOpen < limit) {
      depth++;
      scan = nextOpen + openTag.length;
    } else {
      depth--;
      if (depth === 0) {
        return nextClose;
      }
      scan = nextClose + closeTag.length;
    }
  }

  return -1;
}

/**
 * Applies or toggles [[b]], [[i]], or [[u]] formatting around the current textarea selection.
 * If no text is selected, inserts an empty tag pair and places the caret inside.
 */
export function applyCompanyProfileFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  tag: CompanyProfileFormatTag
): FormatSelectionResult {
  const safeStart = Math.max(0, Math.min(selectionStart, value.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, value.length));

  const openTag = getOpenTag(tag);
  const closeTag = getCloseTag(tag);
  const before = value.slice(0, safeStart);
  const selected = value.slice(safeStart, safeEnd);
  const after = value.slice(safeEnd);

  // Toggle off if the exact selection is immediately enclosed by this tag
  if (before.endsWith(openTag) && after.startsWith(closeTag)) {
    const nextBefore = before.slice(0, before.length - openTag.length);
    const nextAfter = after.slice(closeTag.length);
    return {
      value: nextBefore + selected + nextAfter,
      selectionStart: nextBefore.length,
      selectionEnd: nextBefore.length + selected.length
    };
  }

  // Toggle off if the selection itself spans a single matched tag pair
  if (
    selected.length >= openTag.length + closeTag.length &&
    selected.startsWith(openTag) &&
    selected.endsWith(closeTag)
  ) {
    const matchedClose = findMatchingCloseTagIndex(selected, 0, selected.length, tag);
    if (matchedClose === selected.length - closeTag.length) {
      const inner = selected.slice(openTag.length, matchedClose);
      return {
        value: before + inner + after,
        selectionStart: before.length,
        selectionEnd: before.length + inner.length
      };
    }
  }

  if (selected.length === 0) {
    const nextCaret = safeStart + openTag.length;
    return {
      value: before + openTag + closeTag + after,
      selectionStart: nextCaret,
      selectionEnd: nextCaret
    };
  }

  const nextStart = safeStart + openTag.length;
  return {
    value: before + openTag + selected + closeTag + after,
    selectionStart: nextStart,
    selectionEnd: nextStart + selected.length
  };
}

function parseFormattedNodes(
  text: string,
  start: number,
  end: number,
  depth: number,
  keyPrefix: string
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let cursor = start;
  let plainStart = start;
  let chunkIndex = 0;

  const flushPlain = (upTo: number) => {
    if (upTo > plainStart) {
      nodes.push(text.slice(plainStart, upTo));
    }
  };

  while (cursor < end) {
    const tagStart = text.indexOf('[[', cursor);
    if (tagStart === -1 || tagStart >= end) {
      break;
    }

    // Check exact 5-char opening tag: [[b]], [[i]], or [[u]]
    if (
      tagStart + 5 <= end &&
      text[tagStart + 3] === ']' &&
      text[tagStart + 4] === ']' &&
      VALID_TAGS.has(text[tagStart + 2]) &&
      depth < MAX_FORMAT_NESTING_DEPTH
    ) {
      const tag = text[tagStart + 2] as CompanyProfileFormatTag;
      const closeIndex = findMatchingCloseTagIndex(text, tagStart, end, tag);

      if (closeIndex !== -1) {
        flushPlain(tagStart);
        const closeTagLen = 6; // `[[/x]]`
        const innerStart = tagStart + 5;
        const children = parseFormattedNodes(
          text,
          innerStart,
          closeIndex,
          depth + 1,
          `${keyPrefix}-${chunkIndex}`
        );

        if (children.length > 0) {
          const elementKey = `${keyPrefix}-el-${chunkIndex}`;
          if (tag === 'b') {
            nodes.push(
              React.createElement('strong', { key: elementKey, className: 'font-bold text-white' }, ...children)
            );
          } else if (tag === 'i') {
            nodes.push(
              React.createElement('em', { key: elementKey, className: 'italic' }, ...children)
            );
          } else {
            nodes.push(
              React.createElement(
                'u',
                { key: elementKey, className: 'underline decoration-indigo-400/80 underline-offset-2' },
                ...children
              )
            );
          }
        }

        chunkIndex++;
        cursor = closeIndex + closeTagLen;
        plainStart = cursor;
        continue;
      }
    }

    cursor = tagStart + 2;
  }

  flushPlain(end);
  return nodes;
}

/**
 * Safely renders a company profile description using pure React JSX elements
 * (no dangerouslySetInnerHTML, no HTML interpretation) while preserving line breaks
 * and paragraphs when rendered inside a `whitespace-pre-wrap` container.
 */
export function renderCompanyProfileDescription(rawDescription: string): React.ReactNode {
  const normalized = rawDescription.replace(/\r\n?/g, '\n');
  const nodes = parseFormattedNodes(normalized, 0, normalized.length, 0, 'cpf');
  if (nodes.length === 0) {
    return null;
  }
  return React.createElement(React.Fragment, null, ...nodes);
}
