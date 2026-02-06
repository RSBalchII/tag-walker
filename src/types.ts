import { PGlite } from '@electric-sql/pglite';

export interface TagWalkerConfig {
  db: PGlite;               // Database connection
  synonymsPath?: string;    // Custom synonym dictionary
  maxResults?: number;      // Default 50
  tokenBudget?: number;     // Default 4096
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