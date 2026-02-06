/**
 * Deterministic Semantic Expansion Service
 *
 * Emulates embedding-style semantic matching using static lookup tables:
 * 1. Synonym Ring - WordNet-lite mappings
 * 2. Phonetic Hash - Metaphone for typo tolerance (future)
 */
export interface ExpansionResult {
    original: string;
    synonyms: string[];
    hypernyms: string[];
    phoneticHash?: string;
}
/**
 * Load the synonym ring from JSON file
 */
export declare function loadSynonymRing(customPath?: string): boolean;
/**
 * Expand a single term to its semantic equivalents
 */
export declare function expandTerm(term: string): ExpansionResult;
/**
 * Expand multiple terms (from a parsed query)
 */
export declare function expandTerms(terms: string[]): string[];
/**
 * Expand a query string and return expanded version
 */
export declare function expandQuery(query: string): string;
/**
 * Get expansion tags for ingestion (prefixed with #syn:)
 */
export declare function getExpansionTags(content: string): string[];
/**
 * Check if synonym ring is loaded
 */
export declare function isExpansionReady(): boolean;
