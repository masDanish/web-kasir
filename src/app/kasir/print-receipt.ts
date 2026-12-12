// Cetak struk tanpa meninggalkan layar kasir: halaman struk dibuka di iframe tersembunyi yang mencetak dirinya sendiri.
const ID = "cetak-struk";

/** false = struk gagal dimuat (misalnya sesi berakhir atau koneksi putus). */
export function printReceipt(documentId: number): Promise<boolean> {
  document.getElementById(ID)?.remove();
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.id = ID;
    frame.title = "Cetak struk";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    // bukan display:none, karena tinggi struk harus bisa diukur
    frame.style.cssText = "position:fixed;left:-9999px;top:0;width:400px;height:400px;border:0";
    frame.onload = () => resolve(!!frame.contentDocument?.querySelector(".ipos-struk"));
    frame.src = `/kasir/struk/${documentId}?cetak=1`;
    document.body.append(frame);
  });
}
