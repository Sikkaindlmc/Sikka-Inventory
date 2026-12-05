import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { StackCardData, Tx } from "@/types";
import { splitStackCardRows, STACK_CARD_ROWS_PER_PAGE } from "@/lib/stackCardLayout";
import { weightMT } from "@/lib/weightCalc";

Font.register({ family: "Kalam", src: "/fonts/Kalam-Regular.ttf" });

const columns = [
  { title: "Date", width: "9%" },
  { title: "Transit Type", width: "11%" },
  { title: "Opening", width: "10%" },
  { title: "Inward Qty", width: "10%" },
  { title: "Outward Qty", width: "10%" },
  { title: "Truck No.", width: "12%" },
  { title: "Balance Qty", width: "12%" },
  { title: "Weight MT", width: "10%" },
  { title: "Supervisor", width: "16%" }
];
const styles = StyleSheet.create({
  page: { paddingTop: 16, paddingBottom: 18, paddingHorizontal: 20, fontFamily: "Helvetica", color: "#000000", backgroundColor: "#ffffff" },
  metaRow: { width: "100%", flexDirection: "row", borderLeftWidth: 0.7, borderTopWidth: 0.7, borderColor: "#000000" },
  metaCell: { height: 24, justifyContent: "center", alignItems: "center", paddingHorizontal: 3, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000" },
  firstMetaRow: { height: 24 },
  secondMetaRow: { height: 25 },
  thirdMetaRow: { height: 25 },
  labelCell: { backgroundColor: "#d9e2f3" },
  companyNameCell: { backgroundColor: "#cfe2f3" },
  materialMetaRow: { backgroundColor: "#d9d9d9" },
  logoTitle: { height: 30, width: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center" },
  logo: { width: 17, height: 17, objectFit: "contain", marginRight: 4 },
  logoFallback: { width: 17, marginRight: 4, fontSize: 17, fontWeight: 700, textAlign: "center" },
  title: { fontSize: 10, fontWeight: 700, textDecoration: "underline" },
  label: { fontSize: 7, fontWeight: 700, textAlign: "center" },
  metaValue: { fontSize: 8, fontWeight: 700, textAlign: "center" },
  companyValue: { fontSize: 7.3, lineHeight: 1.15 },
  table: { width: "100%", borderLeftWidth: 0.7, borderTopWidth: 0.7, borderColor: "#000000" },
  tableHeader: { height: 25, flexDirection: "row", backgroundColor: "#fce4d6" },
  headerCell: { justifyContent: "center", alignItems: "center", paddingHorizontal: 2, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000" },
  headerText: { fontSize: 7.2, fontWeight: 700, textAlign: "center" },
  row: { height: 25, flexDirection: "row", position: "relative" },
  deletedRow: { opacity: 0.58 },
  cell: { height: 25, justifyContent: "center", alignItems: "center", paddingHorizontal: 2, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000", overflow: "hidden" },
  value: { fontFamily: "Kalam", color: "#15358f", fontSize: 9, lineHeight: 1.05, textAlign: "center" },
  deletedNote: { fontSize: 5, lineHeight: 1, color: "#64748b", textAlign: "center" },
  strike: { position: "absolute", left: 0, right: 0, top: 12, borderTopWidth: 1.2, borderColor: "#15358f", transform: "rotate(-0.2deg)" },
  footer: { position: "absolute", left: 20, right: 20, bottom: 5, alignItems: "center" },
  footerText: { fontSize: 7, textAlign: "center" }
});

type DisplayRow = {
  tx: Tx;
  transitType: string;
  opening: string;
  inward: string;
  outward: string;
  balance: string;
  weightMT: string;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value)).replaceAll(" ", "-");
}
function formatQty(value: number) {
  return Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
}
function variation(id: string, field: number) {
  let hash = 0;
  const seed = `${id}:${field}`;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  const positive = Math.abs(hash);
  return {
    rotation: ((positive % 41) - 20) / 10,
    shift: (Math.abs(hash >> 5) % 3) - 1,
    fontSize: 8.6 + (Math.abs(hash >> 10) % 9) / 10,
    opacity: 0.9 + (Math.abs(hash >> 15) % 10) / 100
  };
}
function buildRows(rows: Tx[], qtyType: string, packWeight: number): DisplayRow[] {
  let previousBalance = 0;
  return rows.map(tx => {
    const opening = tx.type === "OPENING" ? tx.qty : previousBalance;
    const balance = tx.balance;
    previousBalance = balance;
    return {
      tx,
      transitType: tx.transitType || (tx.type === "OPENING" ? "Opening" : tx.type === "INWARD" ? "Inward" : "Outward"),
      opening: formatQty(opening),
      inward: tx.type === "INWARD" ? formatQty(tx.qty) : "",
      outward: tx.type === "OUTWARD" ? formatQty(tx.qty) : "",
      balance: formatQty(balance),
      weightMT: packWeight > 0 ? formatQty(weightMT(balance, qtyType, packWeight)) : "-"
    };
  });
}
function Handwriting({ value, id, field }: { value: string; id: string; field: number }) {
  const tilt = variation(id, field);
  return <Text wrap={false} style={[styles.value, { marginTop: tilt.shift, fontSize: tilt.fontSize, opacity: tilt.opacity, transform: `rotate(${tilt.rotation}deg)` }]}>{value}</Text>;
}
function PaperRow({ row }: { row?: DisplayRow }) {
  const tx = row?.tx;
  const values = row ? [
    formatDate(tx!.dateTime),
    row.transitType,
    row.opening,
    row.inward,
    row.outward,
    tx!.truckNo,
    row.balance,
    row.weightMT,
    tx!.createdBy.fullName
  ] : Array.from({ length: columns.length }, () => "");
  return <View style={[styles.row, tx?.isDeleted ? styles.deletedRow : undefined]}>
    {values.map((value, index) => <View key={columns[index].title} style={[styles.cell, { width: columns[index].width }]}>
      {value.length > 0 && tx ? index === 1 && tx.isDeleted
        ? <View><Handwriting value={value} id={tx._id} field={index}/><Text style={styles.deletedNote}>Deleted</Text></View>
        : <Handwriting value={value} id={tx._id} field={index}/>
        : null}
    </View>)}
    {tx?.isDeleted && <View style={styles.strike}/>}
  </View>;
}

function MetaCell({ children, width, style }: { children: React.ReactNode; width: string; style?: "labelCell" | "companyNameCell" }) {
  return <View style={[styles.metaCell, { width }, style ? styles[style] : undefined]}>{children}</View>;
}

export default function StackCardDocument({ data }: { data: StackCardData | StackCardData[] }) {
  const cards = Array.isArray(data) ? data : [data];
  const firstCard = cards[0];
  return <Document title={firstCard ? `Stack Card ${firstCard.stackCard.binNo}` : "Stack Card"} author="Sikka Inventory">
    {cards.flatMap(card => {
      const rows = buildRows(card.rows, card.material.qtyType, card.material.packWeight);
      const pages = splitStackCardRows(rows, STACK_CARD_ROWS_PER_PAGE);
      return pages.map((pageRows, pageIndex) => <Page key={`${card.stackCard._id}-${pageIndex}`} size="A4" orientation="landscape" style={styles.page} wrap={false}>
        <View style={[styles.metaRow, styles.firstMetaRow]}>
          <MetaCell width="12%" style="companyNameCell">
            <View style={styles.logoTitle}>
              {card.plant.companyLogo ? <Image src={card.plant.companyLogo} style={styles.logo}/> : <Text style={styles.logoFallback}>S</Text>}
              <Text style={styles.title}>Stack Card</Text>
            </View>
          </MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Company Name</Text></MetaCell>
          <MetaCell width="48%" style="companyNameCell"><Text style={[styles.metaValue, styles.companyValue]}>{`${card.plant.companyName} C/o SIKKA INDUSTRIES & LOGISTOCS`}</Text></MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Plant</Text></MetaCell>
          <MetaCell width="16%" style="companyNameCell"><Text style={styles.metaValue}>{card.stackCard.plantCode}</Text></MetaCell>
        </View>
        <View style={[styles.metaRow, styles.secondMetaRow]}>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Address</Text></MetaCell>
          <MetaCell width="64%" style="companyNameCell"><Text style={styles.metaValue}>{card.plant.plantAddress}</Text></MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>BIN No.</Text></MetaCell>
          <MetaCell width="12%" style="companyNameCell"><Text style={styles.metaValue}>{card.stackCard.binNo}</Text></MetaCell>
        </View>
        <View style={[styles.metaRow, styles.thirdMetaRow, styles.materialMetaRow]}>
          <MetaCell width="13%"><Text style={styles.label}>Material code</Text></MetaCell>
          <MetaCell width="14%"><Text style={styles.metaValue}>{card.material.materialCode}</Text></MetaCell>
          <MetaCell width="14%"><Text style={styles.label}>Material Name</Text></MetaCell>
          <MetaCell width="29%"><Text style={styles.metaValue}>{card.material.materialName}</Text></MetaCell>
          <MetaCell width="15%"><Text style={styles.label}>Category</Text></MetaCell>
          <MetaCell width="15%"><Text style={styles.metaValue}>{card.stackCard.category}</Text></MetaCell>
        </View>
        <View style={styles.table}>
          <View style={styles.tableHeader}>{columns.map(column => <View key={column.title} style={[styles.headerCell, { width: column.width }]}><Text style={styles.headerText}>{column.title}</Text></View>)}</View>
          {Array.from({ length: STACK_CARD_ROWS_PER_PAGE }, (_, rowIndex) => <PaperRow key={pageIndex * STACK_CARD_ROWS_PER_PAGE + rowIndex} row={pageRows[rowIndex]}/>)}
        </View>
        <View style={styles.footer}><Text style={styles.footerText}>This Stack Card digitally generated consider as Original</Text></View>
      </Page>);
    })}
  </Document>;
}
