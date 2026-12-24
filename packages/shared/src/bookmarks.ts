/** Where inside a file a bookmark points. All parts optional: no anchor means the top of the file. */
export interface BookmarkAnchor {
  headingSlug?: string;
  /** Position among the document's blocks; fallback when `textHint` no longer matches. */
  blockIndex?: number;
  /** Start of the block's text, used to find the block again after edits. */
  textHint?: string;
}

export interface Bookmark {
  id: string;
  /** Full path: host root + '/' + workspace-relative path. Normalised to forward slashes, no trailing slash. */
  absPath: string;
  kind: 'file' | 'dir';
  anchor?: BookmarkAnchor;
  /** A folder bookmark that opens the folder as specs. Only the value true counts. */
  specs?: boolean;
  label: string;
  /** Parent folder id; undefined/empty means root. */
  parentId?: string;
  createdAt: number;
}

export interface BookmarkFolder {
  id: string;
  name: string;
  parentId?: string;
  createdAt: number;
}
