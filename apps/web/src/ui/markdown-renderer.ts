import DOMPurify from 'dompurify';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';

const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeStringify);

/**
 * Parse arbitrary Markdown (including GFM tables, nested lists, task items, blockquotes, and code blocks)
 * through Remark -> Rehype -> HTML, then sanitize strictly with DOMPurify.
 */
export function renderMarkdownAstSafeHtml(markdown: string): string {
  const src = String(markdown || '').trim();
  if (!src) return '<div class="md-prose"></div>';
  const rendered = String(markdownProcessor.processSync(src));
  const sanitized = DOMPurify.sanitize(rendered, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur']
  });
  return `<div class="md-prose">${sanitized}</div>`;
}
