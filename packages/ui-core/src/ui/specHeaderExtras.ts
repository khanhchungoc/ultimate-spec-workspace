/** Readable names of linked specs, for the read-only header of a preview. */
import { resolveFrontmatterLink } from '../markdown/frontmatterLinks.ts';
import { parseLocalMarkdownLink } from '../markdown/linkSlicer.ts';
import type { SpecModel } from '../specView.ts';

/** "ID Title" of the spec that a front matter value points to, or null for every other value. */
export function specRefLabel(model: SpecModel, docPath: string, files: readonly string[], key: string, text: string): string | null {
  const link = resolveFrontmatterLink(key, text, docPath, files);
  if (!link || /^[a-z][a-z0-9+.-]*:/i.test(link.href)) return null;
  const { targetPath, headingSlug } = parseLocalMarkdownLink(link.href, docPath);
  for (const item of model.items.values()) {
    if (item.row || item.path !== targetPath || item.heading !== (headingSlug || null)) continue;
    return item.id && !item.title.startsWith(item.id) ? `${item.id} ${item.title}` : item.title;
  }
  return null;
}

/** Puts spec names over the paths in the metadata rows. The written path stays as the hint. */
export function labelSpecRefs(header: HTMLElement, model: SpecModel, docPath: string, files: readonly string[]): void {
  header.querySelectorAll<HTMLElement>('[data-spec-key]').forEach((row) => {
    const value = row.querySelector<HTMLElement>('dd');
    if (!value) return;
    const linked = [...value.querySelectorAll<HTMLElement>('a, .spec-frontmatter-tag')].filter((el) => !el.querySelector('a'));
    for (const el of linked.length > 0 ? linked : value.children.length === 0 ? [value] : []) {
      if (el.dataset.specValue !== undefined) continue;
      const raw = (el.textContent ?? '').trim();
      const label = specRefLabel(model, docPath, files, row.dataset.specKey!, raw);
      if (!label) continue;
      el.dataset.specValue = raw;
      el.title = raw;
      el.textContent = label;
    }
  });
}
