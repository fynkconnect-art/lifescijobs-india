import { fetchLatestPharmaNews } from "@/lib/news";

export const revalidate = 3600;

export async function GET() {
  try {
    const { items } = await fetchLatestPharmaNews();
    return Response.json(items);
  } catch (error) {
    console.error("Could not load pharma news:", error);
    return Response.json({ error: "Could not load pharma news." }, { status: 502 });
  }
}
