import { Suspense } from "react";
import { CollectionsRoute } from "./components/CollectionsRoute";

export default function CollectionsPage() {
  return <Suspense><CollectionsRoute /></Suspense>;
}
