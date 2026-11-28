import { use } from "react";
import { ExamRoom } from "@/components/exam/ExamRoom";

export const metadata = { robots: { index: false, follow: false } };

export default function AttemptPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = use(params);
  return <ExamRoom attemptId={attemptId} />;
}
