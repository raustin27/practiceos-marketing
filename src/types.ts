export interface ArticleSummary {
  id: string;
  slug: string;
  title: string;
  meta_description: string;
  published: string;
  updated: string;
  read_time: number;
  language: string;
  featured_image: string;
  hero_image_url: string;
  keywords: string[];
}

export interface Article extends ArticleSummary {
  content_html: string;
  jsonLd: Record<string, unknown> | null;
}

export interface Env {
  HEYCATCH_API_KEY?: string;
  ASSETS: Fetcher;
}
