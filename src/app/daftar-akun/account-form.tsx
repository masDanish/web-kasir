"use client";

import { useId, useState } from "react";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/components/field";
import {
  ACCOUNT_GROUP_NO,
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABEL,
  type AccountTypeValue,
} from "@/lib/accounting/account-types";
import { submit } from "./actions";

export type Editing = {
  id: number;
  code: string;
  header: boolean;
  type: AccountTypeValue;
  parentId: number | null;
  name: string;
  isCashBank: boolean;
};
export type HeaderOption = { id: number; code: string; name: string; type: AccountTypeValue };

/** Formulir "Tambah / Edit" seperti Daftar Rekening Perkiraan iPOS. */
export function AccountForm({
  editing,
  headers,
  initialType,
}: {
  editing: Editing | null;
  headers: HeaderOption[];
  initialType: AccountTypeValue;
}) {
  const uid = useId();
  const [header, setHeader] = useState(editing?.header ?? false);
  const [type, setType] = useState<AccountTypeValue>(editing?.type ?? initialType);
  const [parentId, setParentId] = useState(editing?.parentId ? String(editing.parentId) : "");
  const choices = headers.filter((h) => h.type === type && h.id !== editing?.id);
  // induk lama berbeda kelompok (data sebelum aturan iPOS) tetap boleh dipertahankan
  const keepOld = editing?.parentId && !choices.some((h) => String(h.id) === parentId) && parentId !== "";
  return (
    <ActionForm action={submit} successHref="/daftar-akun" label="Simpan" cancelHref="/daftar-akun" cancelLabel="Batal">
      <input type="hidden" name="intent" value="save" />
      <input type="hidden" name="id" value={editing?.id ?? ""} />
      <div className="ipos-form-grid">
        <fieldset className="ipos-field">
          <legend>Tipe Perkiraan</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="header" value="1" checked={header} onChange={() => setHeader(true)} />
            Header (Perkiraan tidak dapat diposting)
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="header" value="0" checked={!header} onChange={() => setHeader(false)} />
            Detail (Perkiraan dapat diposting)
          </label>
        </fieldset>
        <label className="ipos-field" htmlFor={`${uid}-kelompok`}>
          <span>Kelompok</span>
          <select
            id={`${uid}-kelompok`}
            name="type"
            className={inputClass}
            value={type}
            onChange={(e) => {
              setType(e.target.value as AccountTypeValue);
              setParentId("");
            }}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_GROUP_NO[t]}-0000 {ACCOUNT_TYPE_LABEL[t].toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="ipos-field" htmlFor={`${uid}-posisi`}>
          <span>Posisi dibawah</span>
          <select
            id={`${uid}-posisi`}
            name="parentId"
            className={inputClass}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
          >
            <option value="">(Paling atas di kelompok {ACCOUNT_TYPE_LABEL[type]})</option>
            {keepOld && <option value={parentId}>(Posisi lama, beda kelompok)</option>}
            {choices.map((h) => (
              <option key={h.id} value={h.id}>
                {h.code} {h.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ipos-field" htmlFor={`${uid}-kode`}>
          <span>Kode Perkiraan</span>
          {editing ? (
            <input id={`${uid}-kode`} value={editing.code} readOnly className={inputClass} />
          ) : (
            <span className="flex items-center gap-2">
              <b aria-hidden>{ACCOUNT_GROUP_NO[type]} -</b>
              <input
                id={`${uid}-kode`}
                name="codeRest"
                maxLength={18}
                required
                autoComplete="off"
                aria-label={`Kode perkiraan sesudah ${ACCOUNT_GROUP_NO[type]}-`}
                className={inputClass}
              />
            </span>
          )}
        </label>
        <label className="ipos-field" htmlFor={`${uid}-nama`}>
          <span>Nama</span>
          <input
            id={`${uid}-nama`}
            name="name"
            defaultValue={editing?.name ?? ""}
            maxLength={100}
            required
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isCashBank" defaultChecked={editing?.isCashBank ?? false} disabled={header} />
          Kas / Bank
        </label>
      </div>
    </ActionForm>
  );
}
