import { guardSection } from "@/server/auth/section";

export default async function SectionLayout({children}: {children:React.ReactNode}) {
  await guardSection("manager");
  return children;
}
