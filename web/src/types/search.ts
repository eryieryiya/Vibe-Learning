/** 全文搜索与术语查询 */

export interface SearchResult {
  id: string;
  title: string;
  tags: string[];
  snippet: string;
  /** 首个命中页码，0 表示标题或摘要命中 */
  page: number;
  score: number;
}

export interface SearchResponse {
  q: string;
  results: SearchResult[];
}

export interface TermTopic {
  id: string;
  title: string;
  plain: string;
  /** 该节点首次出现的页码，0 表示没出现在任何一页 */
  page: number;
}

export interface TermLookupResponse {
  term: string;
  topics: TermTopic[];
}
