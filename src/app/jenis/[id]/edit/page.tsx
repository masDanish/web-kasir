import { notFound } from "next/navigation";
import { SimpleMasterEditor } from "@/components/simple-master-editor";
import { submit } from "../../actions";
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const {id}=await params; const numeric=Number(id); if(!Number.isSafeInteger(numeric)||numeric<1) notFound(); return <SimpleMasterEditor model="category" id={numeric} action={submit} />; }
