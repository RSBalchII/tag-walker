/**
 * Basic NLP utilities for query parsing
 */
export interface ParsedQuery {
    phrases: string[];
    temporal: string[];
    buckets: string[];
    keywords: string[];
}
/**
 * Parse a query to extract different components
 */
export declare function parseQuery(query: string): ParsedQuery;
/**
 * Extract temporal context from query
 */
export declare function extractTemporalContext(query: string): string[];
