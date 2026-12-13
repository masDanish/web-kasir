import { SimpleMasterEditor } from "@/components/simple-master-editor";
import { submit } from "../actions";

export const instant = false;

export default function Page() {
  return <SimpleMasterEditor model="category" action={submit} />;
}
