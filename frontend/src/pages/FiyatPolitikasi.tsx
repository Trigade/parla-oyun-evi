import { IcecekMenu } from "./IcecekMenu";
import { useEffect, useState } from "react";
import { api, type PricingPolicy } from "../api/client";

const varsayilanBloklar = [
  [30, 250], [60, 370], [90, 550], [120, 650], [180, 900], [300, 1450], [600, 2500],
].map(([dk, tl]) => ({ bitis: String(dk), fiyat: String(tl) }));

function formatKurus(kurus: number) {
  return (kurus / 100).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
}

function blokEtiketi(maxDakika: number) {
  if (maxDakika < 60) return `${maxDakika} Dakika`;
  const saat = Math.floor(maxDakika / 60);
  const dk = maxDakika % 60;
  return dk ? `${saat} sa ${dk} dk` : `${saat} Saat`;
}

function aralikMetni(minDakika: number, maxDakika: number) {
  return `${minDakika}–${maxDakika} dk`;
}

export default function FiyatPolitikasi() {
  const [aktifPolitika, setAktifPolitika] = useState<PricingPolicy | null>(null);
  const [gecmisPolitika, setGecmisPolitika] = useState<PricingPolicy[]>([]);
  const [bloklar, setBloklar] = useState(varsayilanBloklar);
  const satirlar = bloklar.map((b, i) => ({
    ...b,
    min: i ? Number(bloklar[i - 1].bitis) + 1 : 0,
    max: Number(b.bitis),
  }));
  const tur = satirlar[satirlar.length - 1].max;
  const [tolerans, setTolerans] = useState("10");
  const [hata, setHata] = useState<string | null>(null);
  const [basari, setBasari] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  async function refresh() {
    setYukleniyor(true);
    setHata(null);
    try {
      const [aktif, tumu] = await Promise.all([
        api.getActivePricingPolicy().catch(() => null),
        api.listPricingPolicies().catch(() => []),
      ]);
      setAktifPolitika(aktif);
      setGecmisPolitika(tumu);
      if (aktif) setTolerans(String(aktif.yuvarlama_tolerans_dakika));
      setBloklar(aktif?.tiers.length ? aktif.tiers.map((t) => ({
        bitis: String(t.max_dakika), fiyat: String(t.tutar_kurus / 100),
      })) : varsayilanBloklar);
    } catch (e) {
      setHata((e as Error).message);
    } finally {
      setYukleniyor(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function guncelle(index: number, alan: "bitis" | "fiyat", deger: string) {
    setBloklar((prev) => prev.map((b, i) => i === index ? { ...b, [alan]: deger } : b));
  }

  async function kaydet() {
    setHata(null);
    setBasari(null);

    const tiers: { min_dakika: number; max_dakika: number; tutar_kurus: number }[] = [];
    for (const { min, max, fiyat } of satirlar) {
      if (!Number.isInteger(max) || max <= min || max > 1440) {
        setHata(`${tiers.length + 1}. satırda bitiş başlangıçtan büyük ve en fazla 1440 olan bir tam sayı olmalıdır.`);
        return;
      }
      const tutarTL = Number(fiyat.replace(",", "."));
      if (!fiyat.trim() || !Number.isFinite(tutarTL) || tutarTL < 0) {
        setHata(`${blokEtiketi(max)} için geçerli bir ücret girin.`);
        return;
      }
      tiers.push({
        min_dakika: min,
        max_dakika: max,
        tutar_kurus: Math.round(tutarTL * 100),
      });
    }

    const toleransDk = Number(tolerans);
    if (tolerans.trim() === "" || !Number.isInteger(toleransDk) || toleransDk < 0 || toleransDk > 30) {
      setHata("Tolerans 0 ile 30 arasında tam sayı olmalıdır.");
      return;
    }

    setKaydediliyor(true);
    try {
      const politika = await api.createPricingPolicy(tiers, toleransDk);
      setBasari(`Yeni fiyatlar ${politika.effective_from} itibarıyla geçerli.`);
      await refresh();
    } catch (e) {
      setHata((e as Error).message);
    } finally {
      setKaydediliyor(false);
    }
  }

  return (
    <div className="page">
      <h1>Fiyat Politikası</h1>
      <p className="muted" style={{ marginBottom: 20 }}>
        Kalış süresinin denk geldiği bloğun ücreti tahsil edilir. Süre ve ücret değişiklikleri
        kaydedildiğinde geçerli olur ve kapanmış oturumları etkilemez.
      </p>

      {hata && <div className="alert alert--error">{hata}</div>}
      {basari && <div className="alert alert--success">{basari}</div>}

      {yukleniyor ? (
        <p className="muted">Yükleniyor...</p>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 20 }}>
            <h2>Ücretleri Güncelle</h2>
            {!aktifPolitika && (
              <p className="muted" style={{ marginBottom: 12 }}>
                Henüz kayıtlı bir fiyat politikası yok; aşağıda varsayılan ücretler gösteriliyor.
              </p>
            )}
            <table>
              <thead>
                <tr>
                  <th>Süre</th>
                  <th>Kapsadığı Aralık</th>
                  <th>Bitiş (dk)</th>
                  <th>Ücret (TL)</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {satirlar.map(({ min, max, bitis, fiyat }, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600 }}>
                      <label htmlFor={`fiyat-${i}`}>{bitis ? blokEtiketi(max) : "—"}</label>
                    </td>
                    <td className="muted">{max > min ? aralikMetni(min, max) : "—"}</td>
                    <td>
                      <input type="number" min={min + 1} max={1440} value={bitis}
                        aria-label={`${i + 1}. blok bitiş (dk)`} style={{ maxWidth: 110 }}
                        onChange={(e) => guncelle(i, "bitis", e.target.value)} />
                    </td>
                    <td>
                      <input
                        id={`fiyat-${i}`}
                        inputMode="decimal"
                        value={fiyat}
                        onChange={(e) => guncelle(i, "fiyat", e.target.value)}
                        style={{ maxWidth: 140 }}
                      />
                    </td>
                    <td>
                      <button type="button" disabled={bloklar.length === 1}
                        onClick={() => setBloklar(bloklar.filter((_, j) => j !== i))}>Satır sil</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" disabled={bloklar.length >= 20}
              onClick={() => setBloklar([...bloklar, { bitis: "", fiyat: "" }])}>Satır ekle</button>
            {tur > 0 && tur <= 1440 && (
              <p className="muted" style={{ marginTop: 12 }}>
                {blokEtiketi(tur).toLowerCase()} sınırını aşan kalışlarda her tam tur için son bloğun
                ücreti, kalan süre için ilgili bloğun ücreti alınır.
              </p>
            )}
            <div className="field-row" style={{ marginTop: 8 }}>
              <label htmlFor="tolerans">Tolerans (dk)</label>
              <input
                id="tolerans"
                inputMode="numeric"
                value={tolerans}
                onChange={(e) => setTolerans(e.target.value)}
                style={{ maxWidth: 100 }}
              />
            </div>
            <p className="muted" style={{ marginTop: 4 }}>
              Müşteri ilk {tolerans || 0} dakika içinde çıkarsa ücret alınmaz; bir blok bu kadar dakikaya kadar aşılırsa bir sonraki blok ücreti alınmaz.
            </p>
            <div className="field-row" style={{ marginTop: 8 }}>
              <button onClick={kaydet} disabled={kaydediliyor}>
                {kaydediliyor ? "Kaydediliyor..." : "Kaydet ve Uygula"}
              </button>
            </div>
          </div>

          <div className="card">
            <h2>Fiyat Geçmişi</h2>
            {gecmisPolitika.length === 0 ? (
              <p className="muted">Henüz bir fiyat politikası yok.</p>
            ) : (
              gecmisPolitika.map((p) => (
                <div key={p.version_id} style={{ marginBottom: 16 }}>
                  <p style={{ marginBottom: 4 }}>
                    {p.effective_from}
                    {aktifPolitika?.version_id === p.version_id && (
                      <span className="badge badge--nakit" style={{ marginLeft: 8 }}>Aktif</span>
                    )}
                    <span className="muted" style={{ marginLeft: 8 }}>Tolerans: {p.yuvarlama_tolerans_dakika} dk</span>
                  </p>
                  <table>
                    <tbody>
                      {p.tiers.map((t) => (
                        <tr key={t.id}>
                          <td>{blokEtiketi(t.max_dakika)}</td>
                          <td className="muted">{aralikMetni(t.min_dakika, t.max_dakika)}</td>
                          <td>{formatKurus(t.tutar_kurus)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
          </div>
        </>
      )}
      <IcecekMenu />
    </div>
  );
}
