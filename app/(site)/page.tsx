import { DescribeForm } from "@/components/DescribeForm";

// Describe (/). The drill switch comes only from the URL (?drill=1) and has no
// visible control.
export default async function DescribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const drill = params.drill === "1";
  return <DescribeForm drill={drill} />;
}
