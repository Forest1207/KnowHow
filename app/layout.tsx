import type { Metadata } from 'next';
export const metadata: Metadata = {title:'KnowHow · 个人知识工作台',description:'个人资料库、知识连接与文献前沿'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="zh-CN"><body>{children}</body></html>}
