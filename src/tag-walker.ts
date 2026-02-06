import { PGlite } from '@electric-sql/pglite';
import { SearchResult, TagWalkerConfig } from './types';
import { expandTerms, loadSynonymRing, isExpansionReady } from './expansion';
import { parseQuery } from './nlp';

export class TagWalker {
  private db: PGlite;
  private synonymsPath?: string;
  private maxResults: number;
  private tokenBudget: number;

  constructor(config: TagWalkerConfig) {
    this.db = config.db;
    this.synonymsPath = config.synonymsPath;
    this.maxResults = config.maxResults ?? 50;
    this.tokenBudget = config.tokenBudget ?? 4096;

    // Initialize synonym ring
    if (this.synonymsPath) {
      loadSynonymRing(this.synonymsPath);
    } else {
      loadSynonymRing();
    }
  }

  /**
   * Main search function that implements the Tag-Walker protocol
   * 3-phase search: Anchor (direct FTS) → Pivot (tag extraction) → Walk (associative expansion)
   */
  async search(query: string, options?: { buckets?: string[]; tags?: string[]; provenance?: 'internal' | 'external' | 'quarantine' | 'all' }): Promise<SearchResult[]> {
    const buckets = options?.buckets || [];
    const tags = options?.tags || [];
    const provenance = options?.provenance || 'all';

    // 1. Parse the query to extract meaningful terms
    const parsedQuery = parseQuery(query);
    
    // Apply Deterministic Semantic Expansion (Synonym Ring)
    const parsedWords = parsedQuery.keywords.filter(w => w.length > 2);
    const semanticExpandedTerms = isExpansionReady() ? expandTerms(parsedWords) : parsedWords;
    const semanticExpandedQuery = semanticExpandedTerms.join(' ');
    
    // 2. Direct Search (The Anchor) - Using SQL FTS
    const anchorResults = await this.anchorSearch(semanticExpandedQuery, buckets, tags, provenance);
    
    if (anchorResults.length === 0) {
      // If no direct results, try with fuzzy matching
      return await this.anchorSearch(semanticExpandedQuery, buckets, tags, provenance, true);
    }

    // 3. The Walk (Associative Discovery) - Find related items through shared tags
    const neighborResults = await this.walkSearch(anchorResults, buckets, tags, provenance);

    // Combine and deduplicate results
    const allResults = [...anchorResults, ...neighborResults];
    const uniqueResults = this.dedupeResults(allResults);

    // Sort by score
    return uniqueResults.sort((a, b) => b.score - a.score);
  }

  /**
   * Ingest content into the database with associated tags
   */
  async ingest(content: string, tags: string[], source: string): Promise<string> {
    // Generate a unique ID for the content
    const id = this.generateId(content, source);
    
    // Ensure the table exists
    await this.ensureTableExists();
    
    // Insert into the database
    const query = `
      INSERT INTO tag_walker_content (id, content, source, tags, timestamp, provenance) 
      VALUES ($1, $2, $3, $4, NOW(), 'internal')
      ON CONFLICT (id) DO UPDATE SET 
        content = EXCLUDED.content,
        source = EXCLUDED.source,
        tags = EXCLUDED.tags,
        timestamp = NOW(),
        provenance = EXCLUDED.provenance
    `;
    
    await this.db.query(query, [id, content, source, tags]);
    
    return id;
  }

  /**
   * Direct search (The Anchor) - FTS on content
   */
  private async anchorSearch(
    query: string, 
    buckets: string[] = [], 
    tags: string[] = [], 
    provenance: 'internal' | 'external' | 'quarantine' | 'all' = 'all',
    fuzzy: boolean = false
  ): Promise<SearchResult[]> {
    // Sanitize query for FTS
    const sanitizedQuery = this.sanitizeFtsQuery(query);
    if (!sanitizedQuery) return [];

    // Construct FTS query string
    let tsQueryString = sanitizedQuery.trim();
    if (fuzzy) {
      tsQueryString = tsQueryString.split(/\s+/).join(' | ');
    } else {
      tsQueryString = tsQueryString.split(/\s+/).join(' & ');
    }

    let anchorQuery = `
      SELECT id, content, source, timestamp, tags, score
      FROM tag_walker_content
      WHERE to_tsvector('simple', content) @@ to_tsquery('simple', $1)
    `;

    let anchorParams: any[] = [tsQueryString];

    // Add provenance filter
    if (provenance !== 'all' && provenance !== 'quarantine') {
      const provParamIdx = anchorParams.length + 1;
      anchorQuery += ` AND provenance = $${provParamIdx}`;
      anchorParams.push(provenance);
    } else if (provenance === 'all') {
      anchorQuery += ` AND provenance != 'quarantine'`;
    } else if (provenance === 'quarantine') {
      anchorQuery += ` AND provenance = 'quarantine'`;
    }

    // Add tag filters
    if (tags.length > 0) {
      const tagParamIdx = anchorParams.length + 1;
      anchorQuery += ` AND EXISTS (
        SELECT 1 FROM unnest(tags) as tag WHERE tag = ANY($${tagParamIdx})
      )`;
      anchorParams.push(tags);
    }

    // Add bucket filters (if applicable)
    if (buckets.length > 0) {
      const bucketParamIdx = anchorParams.length + 1;
      anchorQuery += ` AND EXISTS (
        SELECT 1 FROM unnest(buckets) as bucket WHERE bucket = ANY($${bucketParamIdx})
      )`;
      anchorParams.push(buckets);
    }

    const limitParamIdx = anchorParams.length + 1;
    anchorQuery += ` ORDER BY score DESC, timestamp DESC LIMIT $${limitParamIdx}`;
    anchorParams.push(this.maxResults);

    const result = await this.db.query(anchorQuery, anchorParams);

    if (!result.rows) return [];

    return (result.rows as any[][]).map((row: any[]) => ({
      id: row[0],
      content: row[1],
      source: row[2],
      timestamp: row[3],
      tags: row[4],
      score: row[5]
    }));
  }

  /**
   * Associative search (The Walk) - Find related content through shared tags
   */
  private async walkSearch(
    anchorResults: SearchResult[],
    buckets: string[] = [],
    tags: string[] = [],
    provenance: 'internal' | 'external' | 'quarantine' | 'all' = 'all'
  ): Promise<SearchResult[]> {
    const anchorIds = anchorResults.map(r => r.id);
    if (anchorIds.length === 0) return [];

    let walkQuery = `
      SELECT DISTINCT twc.id, twc.content, twc.source, twc.timestamp, twc.tags, 30.0 as score
      FROM tag_walker_content twc
      JOIN tag_walker_content anchor_tw ON EXISTS (
        SELECT 1 FROM unnest(anchor_tw.tags) as anchor_tag
        JOIN unnest(twc.tags) as shared_tag ON anchor_tag = shared_tag
      )
      WHERE anchor_tw.id = ANY($1)  -- Related to anchor content
        AND twc.id != ALL($1)       -- Exclude anchor content themselves
    `;

    let walkParams: any[] = [anchorIds];

    // Add provenance filter
    if (provenance !== 'all' && provenance !== 'quarantine') {
      const provParamIdx = walkParams.length + 1;
      walkQuery += ` AND twc.provenance = $${provParamIdx}`;
      walkParams.push(provenance);
    } else if (provenance === 'all') {
      walkQuery += ` AND twc.provenance != 'quarantine'`;
    } else if (provenance === 'quarantine') {
      walkQuery += ` AND twc.provenance = 'quarantine'`;
    }

    // Add tag filters
    if (tags.length > 0) {
      const walkParamCount = walkParams.length + 1;
      walkQuery += ` AND EXISTS (
        SELECT 1 FROM unnest(twc.tags) as tag WHERE tag = ANY($${walkParamCount})
      )`;
      walkParams.push(tags);
    }

    // Add bucket filters
    if (buckets.length > 0) {
      const walkBucketParamIdx = walkParams.length + 1;
      walkQuery += ` AND EXISTS (
        SELECT 1 FROM unnest(twc.buckets) as bucket WHERE bucket = ANY($${walkBucketParamIdx})
      )`;
      walkParams.push(buckets);
    }

    const walkLimitParamIdx = walkParams.length + 1;
    walkQuery += ` LIMIT $${walkLimitParamIdx}`;
    walkParams.push(Math.floor(this.maxResults * 0.3)); // Limit walk results to 30% of max

    const result = await this.db.query(walkQuery, walkParams);

    if (!result.rows) return [];

    return (result.rows as any[][]).map((row: any[]) => ({
      id: row[0],
      content: row[1],
      source: row[2],
      timestamp: row[3],
      tags: row[4],
      score: row[5]
    }));
  }

  /**
   * Remove duplicate results based on content similarity
   */
  private dedupeResults(results: SearchResult[]): SearchResult[] {
    const uniqueResults = new Map<string, SearchResult>();
    
    for (const result of results) {
      // Use content as the deduplication key (could be improved with simhash)
      const key = result.content.substring(0, 100).toLowerCase(); // First 100 chars as identifier
      
      if (!uniqueResults.has(key)) {
        uniqueResults.set(key, result);
      } else {
        // If we already have a result with similar content, merge tags
        const existing = uniqueResults.get(key)!;
        existing.tags = [...new Set([...existing.tags, ...result.tags])];
        // Update score if new result has higher score
        if (result.score > existing.score) {
          existing.score = result.score;
        }
      }
    }
    
    return Array.from(uniqueResults.values());
  }

  /**
   * Helper to sanitize queries for FTS engine
   */
  private sanitizeFtsQuery(query: string): string {
    return query
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /**
   * Generate a unique ID for content
   */
  private generateId(content: string, source: string): string {
    // Simple hash-based ID generation
    const str = content.substring(0, 100) + source + Date.now().toString();
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
  }

  /**
   * Ensure the required table exists
   */
  private async ensureTableExists(): Promise<void> {
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS tag_walker_content (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        source TEXT NOT NULL,
        tags TEXT[] DEFAULT '{}',
        buckets TEXT[] DEFAULT '{}',
        timestamp TIMESTAMP DEFAULT NOW(),
        provenance TEXT DEFAULT 'internal',
        score REAL DEFAULT 100.0
      );
      
      -- Create index for faster FTS
      CREATE INDEX IF NOT EXISTS idx_content_fts ON tag_walker_content USING gin(to_tsvector('simple', content));
      
      -- Create indexes for tags and buckets
      CREATE INDEX IF NOT EXISTS idx_content_tags ON tag_walker_content USING gin(tags);
      CREATE INDEX IF NOT EXISTS idx_content_buckets ON tag_walker_content USING gin(buckets);
    `;
    
    await this.db.query(createTableQuery);
  }
}