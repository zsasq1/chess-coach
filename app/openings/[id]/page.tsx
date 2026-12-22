import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpeningScreen } from "@/components/OpeningScreen";
import { COURSES } from "@/data/openings";

type Props = PageProps<"/openings/[id]">;
const find = async ({ params }: Props) => {
  const { id } = await params;
  return COURSES.find((course) => course.id === id);
};

export const generateStaticParams = () => COURSES.map(({ id }) => ({ id }));

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props))?.name };
}

export default async function Page(props: Props) {
  const course = await find(props);
  if (!course) notFound();
  return <OpeningScreen course={course} />;
}
