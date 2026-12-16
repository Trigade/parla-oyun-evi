import { useEffect, useState } from "react";
import { request } from "../api/client";

type Urun = { id: number; ad: string; fiyat_kurus: number; aktif: boolean; sira: number };
const satir = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12 } as const;

export function IcecekMenu() {
  const [liste, setListe] = useState<Urun[]>([]);
  const [hata, setHata] = useState("");
  const [bekle, setBekle] = useState(false);
  const getir = async () => setListe(await request<Urun[]>("/menu?tumu=1"));
  useEffect(() => { getir().catch(e => setHata(e.message)); }, []);

  return <div className="card">
    <h2>İçecek Menüsü</h2>
    {hata && <div className="alert alert--error">{hata}</div>}
    {[...liste, { id: 0, ad: "", fiyat_kurus: 0, aktif: true, sira: (liste.at(-1)?.sira ?? 0) + 1 }].map(u =>
      <form key={JSON.stringify(u)} style={satir} onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget;
        const d = new FormData(form);
        setBekle(true);
        setHata("");
        try {
          await request(u.id ? "/menu/" + u.id : "/menu", {
            method: u.id ? "PATCH" : "POST",
            body: JSON.stringify({ ad: d.get("ad"), fiyat_kurus: Math.round(Number(d.get("tl")) * 100),
              sira: Number(d.get("sira")), aktif: d.has("aktif") }),
          });
          if (!u.id) form.reset();
          await getir();
        } catch (err) { setHata((err as Error).message); }
        finally { setBekle(false); }
      }}>
        <label>Ürün adı<input required name="ad" defaultValue={u.ad} placeholder="Yeni ürün" /></label>
        <label>Fiyat (TL)<input required name="tl" type="number" min="0" step="0.01" defaultValue={u.id ? u.fiyat_kurus / 100 : ""} style={{ width: 105 }} /></label>
        <label>Sıra<input required type="number" name="sira" defaultValue={u.sira} style={{ width: 70 }} /></label>
        <label><input type="checkbox" name="aktif" defaultChecked={u.aktif} /> Aktif</label>
        <button disabled={bekle}>{u.id ? "Kaydet" : "Ürün Ekle"}</button>
      </form>
    )}
  </div>;
}

