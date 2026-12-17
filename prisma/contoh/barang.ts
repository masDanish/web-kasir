// Barang contoh untuk prisma/data-transaksi.ts. Semua nama dan merek karangan.
export type Barang = {
  kode: string;
  nama: string;
  jenis: string;
  merek: string;
  satuan: string;
  modal: number;
  harga: number;
  laku: number; // bobot seberapa sering terjual
  pemasok: string;
  isi?: number; // isi satu dus
  grosir?: number; // harga level 2
  komisi?: number; // komisi sales per satuan
  serial?: boolean;
};

// kode | nama | jenis | merek | satuan | modal | harga | laku | supplier | isi dus | harga grosir | komisi | berseri
const DAFTAR = `
CTH101|Kopi Bubuk Robusta 165 g|Minuman|Kopi Lereng|pcs|11500|14500|8|CTHV3|20|13800
CTH102|Kopi Susu Saset isi 10|Minuman|Kopi Lereng|pak|12800|15500|9|CTHV3|12|15000
CTH103|Teh Celup isi 25|Minuman|Daun Pagi|kotak|5400|7000|7|CTHV3|24
CTH104|Sirup Jeruk 460 ml|Minuman|Segaria|botol|14800|18500|4|CTHV1|12
CTH105|Minuman Isotonik 500 ml|Minuman|Segaria|botol|5200|7000|8|CTHV1|24
CTH106|Susu UHT Full Cream 1 L|Minuman|Susu Padang|kotak|15800|19000|6|CTHV1|12|18300
CTH107|Minyak Goreng 1 L|Sembako|Tiga Daun|botol|16200|18500|10|CTHV4|12|17800
CTH108|Minyak Goreng 2 L|Sembako|Tiga Daun|botol|31800|36000|7|CTHV4|6|35000
CTH109|Tepung Terigu 1 kg|Sembako|Gandum Emas|pcs|10200|12500|7|CTHV4|12
CTH110|Kecap Manis 550 ml|Sembako|Dapur Ibu|botol|19500|23500|5|CTHV4|12
CTH111|Saus Sambal 335 ml|Sembako|Dapur Ibu|botol|11200|14000|5|CTHV4|24
CTH112|Garam Halus 250 g|Sembako|Dapur Ibu|pcs|2100|3000|5|CTHV4|40
CTH113|Telur Ayam|Sembako|Tanpa Merek|kg|25500|29000|9|CTHV4
CTH114|Beras Premium 10 kg|Sembako|Padi Raya|karung|138000|152000|5|CTHV4||148000|1000
CTH115|Keripik Singkong 180 g|Makanan ringan|Renyahku|pcs|8600|12000|8|CTHV5|20
CTH116|Kacang Panggang 200 g|Makanan ringan|Renyahku|pcs|13200|17500|5|CTHV5|20
CTH117|Wafer Cokelat 120 g|Makanan ringan|Manisku|pcs|7300|10000|7|CTHV5|24
CTH118|Permen Mint isi 50|Makanan ringan|Manisku|pak|6900|9500|4|CTHV5|20
CTH119|Cokelat Batang 60 g|Makanan ringan|Manisku|pcs|9800|13500|5|CTHV5|24
CTH120|Roti Tawar Kupas|Makanan ringan|Roti Harian|pcs|12500|16000|6|CTHV5
CTH121|Sampo Botol 170 ml|Perawatan diri|Wangi Asri|botol|18700|24000|4|CTHV6|24||250
CTH122|Pasta Gigi 190 g|Perawatan diri|Putih Segar|pcs|11600|15000|6|CTHV6|24
CTH123|Sikat Gigi isi 3|Perawatan diri|Putih Segar|pak|9400|13500|3|CTHV6|24
CTH124|Tisu Wajah 250 Lembar|Kebutuhan rumah|Lembut|pak|9100|12500|7|CTHV6|24
CTH125|Sabun Cuci Piring 755 ml|Kebutuhan rumah|Kinclong|pcs|12100|15500|6|CTHV6|12
CTH126|Pembersih Lantai 770 ml|Kebutuhan rumah|Kinclong|pcs|10900|14000|4|CTHV6|12
CTH127|Pulpen Gel Hitam|Alat tulis|Garis|pcs|2800|4500|5|CTHV7|48
CTH128|Kertas HVS A4 70 g|Alat tulis|Garis|rim|43500|51000|4|CTHV7|5|49000|500
CTH129|Baterai AA isi 2|Elektronik|Daya Plus|pak|10400|15000|4|CTHV7|24
CTH130|Lampu LED 9 Watt|Elektronik|Daya Plus|pcs|17800|25000|4|CTHV7|20||500
CTH131|Setrika Listrik 300 W|Elektronik|Rumaku|pcs|118000|159000|1|CTHV7|||5000|ya
CTH132|Blender 1 Liter|Elektronik|Rumaku|pcs|236000|305000|1|CTHV7|||10000|ya`;

const angka = (x: string | undefined) => (x ? Number(x) : undefined);
export const BARANG: Barang[] = DAFTAR.trim()
  .split("\n")
  .map((baris) => {
    const k = baris.trim().split("|");
    return {
      kode: k[0],
      nama: k[1],
      jenis: k[2],
      merek: k[3],
      satuan: k[4],
      modal: Number(k[5]),
      harga: Number(k[6]),
      laku: Number(k[7]),
      pemasok: k[8],
      isi: angka(k[9]),
      grosir: angka(k[10]),
      komisi: angka(k[11]),
      serial: k[12] === "ya",
    };
  });
