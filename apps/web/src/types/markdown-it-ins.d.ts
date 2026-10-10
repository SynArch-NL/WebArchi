// markdown-it-ins ships no types: a markdown-it plugin for inserted text (++text++).
declare module 'markdown-it-ins' {
  import type { MarkdownIt } from 'markdown-it';

  export default function insert(md: MarkdownIt): void;
}
