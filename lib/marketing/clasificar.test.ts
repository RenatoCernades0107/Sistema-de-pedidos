import { describe, expect, it } from "vitest";
import { leerResultadosSerper } from "./buscador";
import {
  candidatasWeb,
  dominioPropio,
  esDirectorio,
  esRuc,
  leerClasificacion,
  normalizarRed,
  promptClasificacion,
  raizWeb,
  type DatosClasificacion,
} from "./clasificar";
import { esIpPrivada, textoDeHtml } from "./pagina-web";

const r = (url: string, titulo = "t", fragmento = "f") => ({ url, titulo, fragmento });

const datos = (extra: Partial<DatosClasificacion> = {}): DatosClasificacion => ({
  nombre: "Letreros Lima SAC",
  empresa: null,
  ruc: "20123456789",
  ciudad: "Lima",
  email: null,
  sitioWebOdoo: null,
  resultados: [
    r("https://letreroslima.pe/nosotros"),
    r("https://www.facebook.com/letreroslima/posts/123"),
    r("https://www.instagram.com/letreroslima/"),
    r("https://www.universidadperu.com/empresas/letreros-lima.php"),
  ],
  paginas: [],
  compras: [],
  ...extra,
});

describe("esRuc / dominioPropio / raizWeb", () => {
  it("reconoce RUC de empresa y de persona con negocio", () => {
    expect(esRuc("20123456789")).toBe(true);
    expect(esRuc("10456789012")).toBe(true);
    expect(esRuc("45678901")).toBe(false);
    expect(esRuc(null)).toBe(false);
  });

  it("el dominio del correo solo si no es gratuito", () => {
    expect(dominioPropio("ventas@acme.com.pe")).toBe("acme.com.pe");
    expect(dominioPropio("juan@gmail.com")).toBeNull();
    expect(dominioPropio("Ana@HOTMAIL.com")).toBeNull();
    expect(dominioPropio("sin-arroba")).toBeNull();
  });

  it("la raíz de una web, solo http(s)", () => {
    expect(raizWeb("https://Acme.pe/nosotros?x=1")).toBe("https://acme.pe");
    expect(raizWeb("acme.pe")).toBe("https://acme.pe");
    expect(raizWeb("ftp://acme.pe")).toBeNull();
    expect(raizWeb("javascript:alert(1)")).toBeNull();
    expect(normalizarRed("javascript://facebook.com/x")).toBeNull();
  });
});

describe("candidatasWeb", () => {
  it("descarta redes y directorios, y no repite host", () => {
    expect(
      candidatasWeb([
        r("https://www.facebook.com/acme"),
        r("https://www.datosperu.org/empresa-acme.php"),
        r("https://consultaruc.win/20123456789"),
        r("https://acme.pe/"),
        r("https://www.acme.pe/contacto"),
        r("https://otra.com"),
        r("https://tercera.com"),
      ]),
    ).toEqual(["https://acme.pe/", "https://otra.com"]);
  });

  it("los sitios de consulta de RUC son directorios", () => {
    expect(esDirectorio("https://www.ruc.com.pe/x")).toBe(true);
    expect(esDirectorio("https://rucperu.com/x")).toBe(true);
    expect(esDirectorio("https://trucos.pe")).toBe(false);
  });
});

describe("normalizarRed", () => {
  it("lleva publicaciones al perfil", () => {
    expect(normalizarRed("https://m.facebook.com/acme/posts/1")).toEqual({ red: "facebook", url: "https://www.facebook.com/acme" });
    expect(normalizarRed("https://www.instagram.com/acme/?hl=es")).toEqual({ red: "instagram", url: "https://www.instagram.com/acme" });
    expect(normalizarRed("https://www.tiktok.com/@acme/video/7")).toEqual({ red: "tiktok", url: "https://www.tiktok.com/@acme" });
    expect(normalizarRed("https://www.facebook.com/profile.php?id=42")).toEqual({
      red: "facebook",
      url: "https://www.facebook.com/profile.php?id=42",
    });
  });

  it("rutas que no son un perfil, y otros sitios, no", () => {
    expect(normalizarRed("https://www.facebook.com/sharer.php?u=x")).toBeNull();
    expect(normalizarRed("https://www.instagram.com/p/ABC")).toBeNull();
    expect(normalizarRed("https://www.tiktok.com/discover/acme")).toBeNull();
    expect(normalizarRed("https://acme.pe")).toBeNull();
  });
});

describe("leerClasificacion", () => {
  it("acepta lo que salió de los resultados", () => {
    const c = leerClasificacion(
      '```json\n{"segmento":"publicidad_letreros","resumen":"Hace letreros luminosos.","confianza":0.9,"coincide":true,' +
        '"sitio_web":"https://letreroslima.pe/nosotros","facebook":"https://www.facebook.com/letreroslima","instagram":"https://instagram.com/letreroslima","tiktok":null}\n```',
      datos(),
    );
    expect(c).toEqual({
      segmento: "publicidad_letreros",
      resumen: "Hace letreros luminosos.",
      confianza: 0.9,
      sitioWeb: "https://letreroslima.pe",
      facebook: "https://www.facebook.com/letreroslima",
      instagram: "https://www.instagram.com/letreroslima",
      tiktok: null,
    });
  });

  it("descarta enlaces inventados y los de directorios", () => {
    const c = leerClasificacion(
      JSON.stringify({
        segmento: "publicidad_letreros",
        resumen: "x",
        confianza: 0.8,
        coincide: true,
        sitio_web: "https://www.universidadperu.com/empresas/letreros-lima.php",
        facebook: "https://www.facebook.com/otra-empresa",
        instagram: null,
        tiktok: "https://www.tiktok.com/@inventado",
      }),
      datos(),
    );
    expect(c.sitioWeb).toBeNull();
    expect(c.facebook).toBeNull();
    expect(c.tiktok).toBeNull();
  });

  it("sin coincidencia no guarda enlaces y limita la confianza", () => {
    const c = leerClasificacion(
      '{"segmento":"embalaje_industria","resumen":"Por sus compras.","confianza":0.9,"coincide":false,"sitio_web":"https://letreroslima.pe"}',
      datos(),
    );
    expect(c).toMatchObject({ segmento: "embalaje_industria", confianza: 0.4, sitioWeb: null, facebook: null });
  });

  it("un segmento desconocido pasa a otro", () => {
    expect(leerClasificacion('{"segmento":"panaderia","resumen":"","confianza":2,"coincide":false}', datos())).toMatchObject({
      segmento: "otro",
      confianza: 0.4,
      resumen: "Otro / sin clasificar",
    });
  });

  it("la web de Odoo o la del correo valen aunque Google no la traiga", () => {
    const c = leerClasificacion(
      '{"segmento":"otro","resumen":"x","confianza":0.5,"coincide":true,"sitio_web":"https://acme.com.pe/"}',
      datos({ resultados: [], email: "ventas@acme.com.pe" }),
    );
    expect(c.sitioWeb).toBe("https://acme.com.pe");
  });

  it("lanza si no es JSON", () => {
    expect(() => leerClasificacion("No sé", datos())).toThrow("no se pudo leer");
    expect(() => leerClasificacion('{"resumen":"sin segmento"}', datos())).toThrow("formato");
  });
});

describe("promptClasificacion", () => {
  it("incluye datos, resultados y compras", () => {
    const p = promptClasificacion(datos({ compras: [{ producto: "Acrílico 3mm", categoria: "Acrílicos", unidades: 12 }] }));
    expect(p).toContain("RUC: 20123456789");
    expect(p).toContain("https://letreroslima.pe/nosotros");
    expect(p).toContain("- Acrílico 3mm [Acrílicos]: 12");
  });

  it("persona natural sin búsqueda", () => {
    const p = promptClasificacion(datos({ ruc: null, resultados: [] }));
    expect(p).toContain("no tiene (persona natural");
    expect(p).toContain("(no se buscó o no hubo resultados)");
  });
});

describe("leerResultadosSerper", () => {
  it("toma la ficha de Google y los orgánicos", () => {
    expect(
      leerResultadosSerper({
        knowledgeGraph: { title: "Acme", website: "https://acme.pe", description: "Letreros" },
        organic: [{ title: "Acme - Facebook", link: "https://facebook.com/acme", snippet: "Letreros" }, { title: "sin link" }],
      }),
    ).toEqual([
      { titulo: "Acme", url: "https://acme.pe", fragmento: "Letreros" },
      { titulo: "Acme - Facebook", url: "https://facebook.com/acme", fragmento: "Letreros" },
    ]);
    expect(leerResultadosSerper(null)).toEqual([]);
  });
});

describe("pagina-web", () => {
  it("reconoce IPs internas", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
      expect(esIpPrivada(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "200.48.225.130", "2606:4700::1111"]) expect(esIpPrivada(ip), ip).toBe(false);
  });

  it("saca título, descripción y texto, sin scripts ni estilos", () => {
    const { titulo, texto } = textoDeHtml(
      `<html><head><title>Acme &amp; Cía</title><meta name="description" content="Letreros luminosos en Lima"><style>.x{}</style></head>
       <body><script>alert(1)</script><h1>Somos fabricantes</h1><p>de letreros &aacute;crílicos</p></body></html>`,
    );
    expect(titulo).toBe("Acme & Cía");
    expect(texto).toContain("Letreros luminosos en Lima");
    expect(texto).toContain("Somos fabricantes · de letreros ácrílicos");
    expect(texto).not.toContain("alert");
  });
});
