import Link from "next/link";
import { BookOpen } from "lucide-react";

export const metadata = { title: "Instruccions · Som Llar Justificacions" };

interface Seccio {
  id: string;
  titol: string;
  passos: React.ReactNode[];
}

/** Usual order of work, from loading A3 to the funder's report */
const FLUX: Seccio[] = [
  {
    id: "a3",
    titol: "1. Carregar l'Excel d'A3",
    passos: [
      <>Trieu l&apos;<strong>exercici</strong> al selector de dalt i feu clic a <strong>Pujar Excel A3</strong>.</>,
      <>Es recomana el full de la graella de traspàs (<em>AExportar_Graella</em>). Si el fitxer té un full <em>Negatius</em>, es pot importar alhora.</>,
      <>Només s&apos;importen les factures de l&apos;exercici actiu. Les nòmines sense equivalència no s&apos;importen mai, perquè contenen dades personals.</>,
      <>En acabar, el resum diu quantes factures són noves, quantes han canviat i quantes no tenen partida. Queda registrat a l&apos;<Link href="/historial">Historial</Link> amb el nom del fitxer.</>,
    ],
  },
  {
    id: "equivalencies",
    titol: "2. Revisar les factures sense partida",
    passos: [
      <>Les línies amb un compte sense equivalència queden com a <strong>pendents de correspondència</strong>.</>,
      <>A <Link href="/equivalencies">Equivalències A3</Link> relacioneu el compte comptable amb la partida (<em>DD_...</em>). Les properes càrregues ja l&apos;aplicaran.</>,
    ],
  },
  {
    id: "canvis",
    titol: "3. Revisar els canvis de l'A3",
    passos: [
      <>A <Link href="/canvis">Canvis A3</Link> surten les factures que l&apos;A3 ha modificat des de la càrrega anterior, amb el valor anterior i l&apos;actual.</>,
      <>Comproveu si cal ajustar la imputació i marqueu-les com a revisades. Qui les revisa queda a l&apos;Historial.</>,
    ],
  },
  {
    id: "imputar",
    titol: "4. Imputar les despeses als projectes",
    passos: [
      <>A <Link href="/despeses">Despeses i Imputació</Link> obriu una factura i repartiu-ne el cost per % o per import entre projectes. S&apos;imputa el <strong>cost total</strong> (base + IVA), sense descomptar l&apos;IRPF.</>,
      <>Per imputar diverses factures alhora, seleccioneu-les i feu servir les accions en bloc.</>,
      <>Per imputar molts percentatges de cop (per exemple, els Serveis), feu servir <strong>Importar imputacions (Excel)</strong> amb el fitxer de treball: un full per partida i una columna de % per projecte.</>,
      <>Si una part de la factura no es pot imputar (per exemple, mesos fora del període del projecte), indiqueu-la a <strong>Part no subvencionable</strong>, amb el motiu.</>,
      <>En factures de subministraments o assegurances amb el període facturat a la descripció, la web <strong>suggereix</strong> quin % queda dins del període del projecte. Apliqueu-lo o modifiqueu-lo i deseu per confirmar-lo. El filtre <em>Període facturat: suggeriment pendent</em> mostra les que falten.</>,
      <>Si un document no quadra amb el <em>Total document</em> d&apos;A3 per uns cèntims, seleccioneu-lo i feu servir <strong>Quadrar amb A3</strong>.</>,
      <>Els avisos de pressupost superat o de factura fora del període del projecte no impedeixen desar: són per revisar-los.</>,
    ],
  },
  {
    id: "seguiment",
    titol: "5. Fer el seguiment",
    passos: [
      <>El <Link href="/">Quadre de comandament</Link> resumeix el cost, l&apos;imputat, el pendent d&apos;imputar i les alertes. Cada targeta porta a la pantalla on es resol.</>,
      <>La <Link href="/matriu">Matriu Justificativa</Link> mostra cada factura amb el % i l&apos;import de cada projecte, i es pot exportar en Excel.</>,
    ],
  },
  {
    id: "informes",
    titol: "6. Preparar la justificació",
    passos: [
      <>A <Link href="/informes">Informes</Link> trieu el projecte: hi ha el total per partida, l&apos;execució del pressupost i el detall de factures. Es descarrega en Excel.</>,
      <>Les factures fora del període del projecte s&apos;han de revisar. Quan la imputació excepcional és correcta, marqueu-la com a <strong>revisada</strong> i deixarà de sortir com a avís.</>,
      <>Quan la justificació s&apos;ha presentat, marqueu-la com a <strong>presentada</strong>: els seus imports queden bloquejats fins que es desmarqui.</>,
    ],
  },
];

const ALTRES: Seccio[] = [
  {
    id: "projectes",
    titol: "Projectes i partides",
    passos: [
      <>A <Link href="/projectes">Projectes</Link> es mantenen el codi, el finançador, l&apos;àrea, el pressupost i el <strong>període de justificació</strong> (<em>dd/mm/aaaa-dd/mm/aaaa</em>), que activa els avisos de fora de període.</>,
      <>A <Link href="/partides">Partides</Link> hi ha el catàleg de partides de despesa directa.</>,
    ],
  },
  {
    id: "permisos",
    titol: "Historial i permisos",
    passos: [
      <>L&apos;<Link href="/historial">Historial</Link> registra tots els canvis i permet afegir notes.</>,
      <>A la pestanya <Link href="/historial?tab=permisos">Permisos</Link> es defineix qui pot editar. La resta de comptes només poden consultar i descarregar.</>,
    ],
  },
];

function Bloc({ s }: { s: Seccio }) {
  return (
    <section id={s.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 scroll-mt-32">
      <h2 className="text-base font-bold text-slate-900">{s.titol}</h2>
      <ul className="mt-3 space-y-2 text-sm text-slate-700 list-disc pl-5 marker:text-emerald-500 [&_a]:font-semibold [&_a]:text-emerald-700 [&_a:hover]:underline">
        {s.passos.map((p, i) => <li key={i}>{p}</li>)}
      </ul>
    </section>
  );
}

export default function InstruccionsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center space-x-2">
          <BookOpen className="w-6 h-6 text-emerald-600" />
          <span>Instruccions</span>
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Com es treballa amb l&apos;aplicatiu, en l&apos;ordre habitual: de la càrrega de l&apos;A3 a l&apos;informe per al finançador.
        </p>
      </div>

      <nav aria-label="Índex de les instruccions" className="flex flex-wrap gap-2 text-xs">
        {[...FLUX, ...ALTRES].map(s => (
          <a key={s.id} href={`#${s.id}`} className="px-2.5 py-1 rounded-full border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700">
            {s.titol.replace(/^\d+\.\s*/, "")}
          </a>
        ))}
      </nav>

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {FLUX.map(s => <Bloc key={s.id} s={s} />)}
      </div>

      <h2 className="text-lg font-black text-slate-900 pt-2">Altres apartats</h2>
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {ALTRES.map(s => <Bloc key={s.id} s={s} />)}
      </div>
    </div>
  );
}
