import Shell from "@/components/Shell";

export default async function Page({ params }: { params: Promise<{ module: string }> }) {
  return <Shell module={(await params).module} />;
}
