import Link from "next/link";
import { PageBody } from "@/components/Page";

export default function NotFound() {
  return (
    <PageBody title="Такой страницы нет">
      <Link href="/" className="btn btn-go">Вернуться к игре</Link>
    </PageBody>
  );
}
