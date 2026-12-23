import type { MetadataRoute } from "next";

const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export default function sitemap(): MetadataRoute.Sitemap {
  const languages = { es: `${site}/`, en: `${site}/en` };
  return [{ url: languages.es, alternates: { languages } }, { url: languages.en, alternates: { languages } }];
}
