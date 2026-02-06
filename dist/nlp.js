/**
 * Basic NLP utilities for query parsing
 */
/**
 * Parse a query to extract different components
 */
export function parseQuery(query) {
    const result = {
        phrases: [],
        temporal: [],
        buckets: [],
        keywords: []
    };
    // Extract quoted phrases
    const phraseRegex = /"([^"]+)"/g;
    let phraseMatch;
    while ((phraseMatch = phraseRegex.exec(query)) !== null) {
        result.phrases.push(phraseMatch[1]);
    }
    // Remove phrases from query for further processing
    let remainingQuery = query.replace(/"[^"]+"/g, '');
    // Extract temporal markers (words starting with @)
    const temporalRegex = /@(\w+)/g;
    let temporalMatch;
    while ((temporalMatch = temporalRegex.exec(remainingQuery)) !== null) {
        result.temporal.push(temporalMatch[1]);
    }
    remainingQuery = remainingQuery.replace(/@\w+/g, '');
    // Extract hashtags (words starting with #)
    const bucketRegex = /#(\w+)/g;
    let bucketMatch;
    while ((bucketMatch = bucketRegex.exec(remainingQuery)) !== null) {
        result.buckets.push(bucketMatch[1]);
    }
    remainingQuery = remainingQuery.replace(/#\w+/g, '');
    // Extract remaining keywords
    result.keywords = remainingQuery.split(/\s+/).filter(kw => kw.length > 0);
    return result;
}
/**
 * Extract temporal context from query
 */
export function extractTemporalContext(query) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const tags = new Set();
    // Regex for "last X months/years"
    const match = query.match(/last\s+(\d+)\s+(months?|years?|days?)/i);
    if (match) {
        const amount = parseInt(match[1]);
        const unit = match[2].toLowerCase();
        tags.add(currentYear.toString()); // Always include current year
        if (unit.startsWith('year')) {
            for (let i = 1; i <= amount; i++) {
                tags.add((currentYear - i).toString());
            }
        }
        else if (unit.startsWith('month')) {
            // If subtracting months goes back to prev year
            const pastDate = new Date(now);
            pastDate.setMonth(now.getMonth() - amount);
            const pastYear = pastDate.getFullYear();
            if (pastYear < currentYear) {
                for (let y = pastYear; y < currentYear; y++)
                    tags.add(y.toString());
            }
        }
    }
    // Detect year ranges like "from 2025 to 2026" or "between 2024 and 2025"
    const rangeMatch = query.match(/\b(from|between)\s+(\d{4})\s+(to|and)\s+(\d{4})\b/i);
    if (rangeMatch) {
        const startYear = parseInt(rangeMatch[2]);
        const endYear = parseInt(rangeMatch[4]);
        // Add all years in the range
        for (let year = Math.min(startYear, endYear); year <= Math.max(startYear, endYear); year++) {
            tags.add(year.toString());
        }
    }
    // Also detect explicit years (2020-2030)
    const yearMatch = query.match(/\b(202[0-9]|203[0-9])\b/g);
    if (yearMatch) {
        yearMatch.forEach(y => tags.add(y));
    }
    return Array.from(tags);
}
