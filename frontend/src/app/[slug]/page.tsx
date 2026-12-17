import { notFound } from 'next/navigation';

export function generateStaticParams() {
  return [{ slug: '_offline-404' }];
}

export default function DynamicPage() {
  notFound();
}
