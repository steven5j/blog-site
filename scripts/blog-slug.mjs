/**
 * ASCII URL slug helpers for blog posts (shared by assign + redirects + sync-rag).
 */
import fs from 'node:fs';
import path from 'node:path';

/** Matches Cloudflare-safe path segments and content entry ids. */
export const ASCII_SLUG_RE = /^[a-zA-Z0-9._~-]+$/;

export function isAsciiSlug(value) {
  return typeof value === 'string' && ASCII_SLUG_RE.test(value);
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function datePartsFromPubDate(pubDate) {
  const m = String(pubDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { year: m[1], month: m[2], day: m[3] };
  const d = new Date(pubDate);
  return {
    year: String(d.getUTCFullYear()),
    month: pad2(d.getUTCMonth() + 1),
    day: pad2(d.getUTCDate()),
  };
}

/**
 * Derive a stable ASCII slug from a content file id (may contain CJK).
 * Appends wpId when present for uniqueness.
 */
export function slugifyId(id, wpId) {
  let base = id
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '-')
    .replace(/[^a-zA-Z0-9._~-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-._~]+|[-._~]+$/g, '')
    .toLowerCase();

  if (!base || base.length < 2) {
    base = wpId ? `post` : 'post';
  }

  if (base.length > 48) {
    base = base.slice(0, 48).replace(/-+$/, '');
  }

  if (wpId) {
    const suffix = `-${wpId}`;
    const maxBase = 80 - suffix.length;
    if (base.length > maxBase) {
      base = base.slice(0, maxBase).replace(/-+$/, '');
    }
    return `${base}${suffix}`;
  }

  return base.slice(0, 80);
}

/**
 * Resolve the public URL slug for a post from frontmatter + file id.
 */
export function urlSlugFromEntry(id, meta = {}) {
  if (meta.slug) {
    if (!isAsciiSlug(meta.slug)) {
      throw new Error(`Invalid slug for ${id}: must be ASCII [a-zA-Z0-9._~-]+`);
    }
    return meta.slug;
  }
  if (isAsciiSlug(id)) return id;
  const wpId = meta.wpId ? Number(meta.wpId) : undefined;
  return slugifyId(id, wpId);
}

export function postHrefFromParts(pubDate, urlSlug) {
  const { year, month, day } = datePartsFromPubDate(pubDate);
  return `/${year}/${month}/${day}/${urlSlug}`;
}

export function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { yaml: '', meta: {}, body: '' };
  const yaml = match[1];
  const body = raw.slice(match[0].length);
  const meta = {};
  for (const line of yaml.split(/\r?\n/)) {
    const m = line.match(/^(\w+):\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    meta[m[1]] = value;
  }
  return { yaml, meta, body };
}

/**
 * List content entries under a collection directory, supporting both
 * flat files (`<slug>.md(x)`) and Astro co-located folders (`<slug>/index.md(x)`).
 * Mirrors Astro 5 `glob()` loader's entry `id` derivation.
 *
 * @param {string} dir
 * @returns {{ id: string; filePath: string }[]}
 */
export function listContentEntries(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];

  /** @param {string} currentDir @param {string} prefix */
  function walk(currentDir, prefix) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, prefix ? `${prefix}/${entry.name}` : entry.name);
      } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
        const stem = entry.name.replace(/\.(md|mdx)$/i, '');
        const id =
          stem === 'index' && prefix
            ? prefix
            : prefix
              ? `${prefix}/${stem}`
              : stem;
        results.push({ id, filePath: fullPath });
      }
    }
  }

  walk(dir, '');
  return results;
}
