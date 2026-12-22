import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonScreen } from "@/components/LessonScreen";
import { LESSONS } from "@/data/lessons";

type Props = PageProps<"/lessons/[theme]">;
const find = async ({ params }: Props) => {
  const { theme } = await params;
  return LESSONS.find((lesson) => lesson.id === theme);
};

export const generateStaticParams = () => LESSONS.map(({ id }) => ({ theme: id }));

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props))?.name };
}

export default async function Page(props: Props) {
  const lesson = await find(props);
  if (!lesson) notFound();
  return <LessonScreen lesson={lesson} />;
}
