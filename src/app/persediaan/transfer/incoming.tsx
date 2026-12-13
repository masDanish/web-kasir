import { ActionForm } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import { terimaKiriman, tolakKiriman } from "../actions";

/** Kiriman dari cabang lain yang masih di jalan: terima atau tolak seluruhnya. */
export function Incoming({ id, allowed }: { id: number; allowed: boolean }) {
  if (!allowed)
    return (
      <section className="ipos-card ipos-card-body max-w-3xl">
        Kiriman ini menunggu diterima. Anda tidak punya hak menerima kiriman.
      </section>
    );
  const hidden = <input type="hidden" name="id" value={id} />;
  return (
    <>
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">Terima kiriman</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <p>Cocokkan barang dengan daftar di atas. Kiriman diterima seluruhnya dan masuk ke stok gudang tujuan.</p>
          <ActionForm action={terimaKiriman} label="Terima kiriman">
            {hidden}
          </ActionForm>
        </div>
      </section>
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">Tolak kiriman</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <p>Bila jumlah atau barangnya tidak cocok, tolak seluruh kiriman. Barang kembali ke stok gudang asal.</p>
          <ActionForm action={tolakKiriman} label="Tolak kiriman">
            {hidden}
            <Field label="Alasan penolakan *">
              <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
            </Field>
          </ActionForm>
        </div>
      </section>
    </>
  );
}
