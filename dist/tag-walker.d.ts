import { SearchResult, TagWalkerConfig } from './types';
export declare class TagWalker {
    private db;
    private synonymsPath?;
    private maxResults;
    private tokenBudget;
    constructor(config: TagWalkerConfig);
    /**
     * Main search function that implements the Tag-Walker protocol
     * 3-phase search: Anchor (direct FTS) → Pivot (tag extraction) → Walk (associative expansion)
     */
    search(query: string, options?: {
        buckets?: string[];
        tags?: string[];
        provenance?: 'internal' | 'external' | 'quarantine' | 'all';
    }): Promise<SearchResult[]>;
    /**
     * Ingest content into the database with associated tags
     */
    ingest(content: string, tags: string[], source: string): Promise<string>;
    /**
     * Direct search (The Anchor) - FTS on content
     */
    private anchorSearch;
    /**
     * Associative search (The Walk) - Find related content through shared tags
     */
    private walkSearch;
    /**
     * Remove duplicate results based on content similarity
     */
    private dedupeResults;
    /**
     * Helper to sanitize queries for FTS engine
     */
    private sanitizeFtsQuery;
    /**
     * Generate a unique ID for content
     */
    private generateId;
    /**
     * Ensure the required table exists
     */
    private ensureTableExists;
}
