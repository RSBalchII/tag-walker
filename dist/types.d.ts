import { PGlite } from '@electric-sql/pglite';
export interface TagWalkerConfig {
    db: PGlite;
    synonymsPath?: string;
    maxResults?: number;
    tokenBudget?: number;
}
export interface SearchResult {
    id: string;
    content: string;
    score: number;
    tags: string[];
    source: string;
    timestamp: number;
}
export interface SearchOptions {
    buckets?: string[];
    tags?: string[];
    provenance?: 'internal' | 'external' | 'quarantine' | 'all';
}
