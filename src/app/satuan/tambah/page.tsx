import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { SimpleMasterEditor } from "@/components/simple-master-editor";
import { submit } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <SimpleMasterEditor model="unit" action={submit} />
    </Suspense>
  );
}
