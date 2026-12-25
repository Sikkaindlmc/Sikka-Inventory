import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { StackCardData } from "@/types";
import { formatStackCardPageSerial, splitStackCardRows, STACK_CARD_ROWS_PER_PAGE } from "@/lib/stackCardLayout";
import { buildStackCardDisplayRows, latestActionFullName, STACK_CARD_COLUMNS } from "@/lib/stackCardDisplayRows";

let registeredKalamFontSource = "";

export function registerStackCardFont(source = "/fonts/Kalam-Regular.ttf") {
  if (registeredKalamFontSource === source) return;
  Font.register({ family: "Kalam", src: source });
  registeredKalamFontSource = source;
}

const styles = StyleSheet.create({
  page: { paddingTop: 17, paddingBottom: 22, paddingHorizontal: 23, fontFamily: "Helvetica", color: "#000000", backgroundColor: "#ffffff" },
  metaRow: { width: "100%", flexDirection: "row", borderLeftWidth: 0.7, borderTopWidth: 0.7, borderColor: "#000000" },
  metaCell: { height: 24, justifyContent: "center", alignItems: "center", paddingHorizontal: 3, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000" },
  firstMetaRow: { height: 21 },
  secondMetaRow: { height: 22 },
  thirdMetaRow: { height: 23 },
  labelCell: { backgroundColor: "#d9e2f3" },
  companyNameCell: { backgroundColor: "#cfe2f3" },
  materialMetaRow: { backgroundColor: "#d9d9d9" },
  logoTitle: { height: 21, width: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center" },
  fyLabel: { fontSize: 7, fontWeight: 700, textAlign: "center" },
  logo: { width: 17, height: 17, objectFit: "contain", marginRight: 4 },
  logoFallback: { width: 17, marginRight: 4, fontSize: 17, fontWeight: 700, textAlign: "center" },
  title: { fontSize: 10, fontWeight: 700, textDecoration: "underline" },
  label: { fontSize: 7, fontWeight: 700, textAlign: "center" },
  metaValue: { fontSize: 8, fontWeight: 700, textAlign: "center" },
  companyValue: { fontSize: 7.3, lineHeight: 1.15 },
  table: { width: "100%", borderLeftWidth: 0.7, borderTopWidth: 0.7, borderColor: "#000000" },
  tableHeader: { height: 21, flexDirection: "row", backgroundColor: "#fce4d6" },
  headerCell: { justifyContent: "center", alignItems: "center", paddingHorizontal: 2, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000" },
  headerText: { fontSize: 7.2, fontWeight: 700, textAlign: "center" },
  row: { height: 22.5, flexDirection: "row", position: "relative" },
  deletedRow: { opacity: 0.58 },
  cell: { height: 22.5, justifyContent: "center", alignItems: "center", paddingHorizontal: 2, borderRightWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#000000", overflow: "hidden" },
  value: { fontFamily: "Kalam", color: "#15358f", fontSize: 9, lineHeight: 1, textAlign: "center" },
  deletedNote: { fontSize: 5, lineHeight: 1, color: "#64748b", textAlign: "center" },
  strike: { position: "absolute", left: 0, right: 0, top: 12, borderTopWidth: 1.2, borderColor: "#15358f", transform: "rotate(-0.2deg)" },
  footer: { position: "absolute", left: 23, right: 23, bottom: 7, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  footerText: { fontSize: 7, textAlign: "left" },
  pageSerial: { fontSize: 7, textAlign: "right" }
});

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
function Handwriting({ value, id, field }: { value: string; id: string; field: number }) {
  const tilt = variation(id, field);
  const uppercaseValue = value.toUpperCase();
  const lineCount = uppercaseValue.split("\n").length;
  const fontSize = lineCount > 2 ? Math.max(4.5, 18 / lineCount) : tilt.fontSize;
  return <Text wrap={false} style={[styles.value, { marginTop: tilt.shift, fontSize, opacity: tilt.opacity, transform: `rotate(${tilt.rotation}deg)` }]}>{uppercaseValue}</Text>;
}
function PaperRow({ row }: { row?: ReturnType<typeof buildStackCardDisplayRows>[number] }) {
  const tx = row?.tx;
  const values = row ? [
    row.date,
    row.transitType,
    row.opening,
    row.inward,
    row.outward,
    tx!.truckNo,
    row.documentNo,
    row.balance,
    row.weightMT,
    latestActionFullName(tx!)
  ] : Array.from({ length: STACK_CARD_COLUMNS.length }, () => "");
  return <View style={[styles.row, tx?.isDeleted ? styles.deletedRow : undefined]}>
    {values.map((value, index) => <View key={STACK_CARD_COLUMNS[index].title} style={[styles.cell, { width: STACK_CARD_COLUMNS[index].width }]}>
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

export default function StackCardDocument({ data, selectedPages }: { data: StackCardData | StackCardData[]; selectedPages?: number[] }) {
  const cards = Array.isArray(data) ? data : [data];
  const firstCard = cards[0];
  const pages = cards.flatMap(card => {
    const rows = buildStackCardDisplayRows(card.rows);
    return splitStackCardRows(rows, STACK_CARD_ROWS_PER_PAGE).map(pageRows => ({ card, pageRows }));
  });
  const selectedPageSet = selectedPages ? new Set(selectedPages) : null;
  const renderedPages = pages.flatMap((page, pageIndex) =>
    !selectedPageSet || selectedPageSet.has(pageIndex + 1) ? [{ ...page, pageIndex }] : []
  );
  return <Document title={firstCard ? `Stack Card ${firstCard.stackCard.binNo}` : "Stack Card"} author="Sikka Inventory">
    {renderedPages.map(({ card, pageRows, pageIndex }) => <Page key={`${card.stackCard._id}-${pageIndex}`} size="A4" orientation="landscape" style={styles.page}>
        <View style={[styles.metaRow, styles.firstMetaRow]}>
          <MetaCell width="12%" style="companyNameCell">
            <View style={styles.logoTitle}>
              {card.plant.companyLogo ? <Image src={card.plant.companyLogo} style={styles.logo}/> : <Text style={styles.logoFallback}>S</Text>}
              <View><Text style={styles.title}>Stack Card</Text><Text style={styles.fyLabel}>FY: {card.stackCard.financialYear || "2026-27"}</Text></View>
            </View>
          </MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Company Name</Text></MetaCell>
          <MetaCell width="48%" style="companyNameCell"><Text style={[styles.metaValue, styles.companyValue]}>{`${card.plant.companyName.toUpperCase()} C/O SIKKA INDUSTRIES & LOGISTOCS`}</Text></MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Plant</Text></MetaCell>
          <MetaCell width="16%" style="companyNameCell"><Text style={styles.metaValue}>{card.stackCard.plantCode.toUpperCase()}</Text></MetaCell>
        </View>
        <View style={[styles.metaRow, styles.secondMetaRow]}>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>Address</Text></MetaCell>
          <MetaCell width="64%" style="companyNameCell"><Text style={styles.metaValue}>{card.plant.plantAddress.toUpperCase()}</Text></MetaCell>
          <MetaCell width="12%" style="labelCell"><Text style={styles.label}>BIN No.</Text></MetaCell>
          <MetaCell width="12%" style="companyNameCell"><Text style={styles.metaValue}>{card.stackCard.binNo.toUpperCase()}</Text></MetaCell>
        </View>
        <View style={[styles.metaRow, styles.thirdMetaRow, styles.materialMetaRow]}>
          <MetaCell width="13%"><Text style={styles.label}>Material code</Text></MetaCell>
          <MetaCell width="14%"><Text style={styles.metaValue}>{card.material.materialCode.toUpperCase()}</Text></MetaCell>
          <MetaCell width="14%"><Text style={styles.label}>Material Name</Text></MetaCell>
          <MetaCell width="29%"><Text style={styles.metaValue}>{card.material.materialName.toUpperCase()}</Text></MetaCell>
          <MetaCell width="15%"><Text style={styles.label}>Category</Text></MetaCell>
          <MetaCell width="15%"><Text style={styles.metaValue}>{card.stackCard.category.toUpperCase()}</Text></MetaCell>
        </View>
        <View style={styles.table}>
          <View style={styles.tableHeader}>{STACK_CARD_COLUMNS.map(column => <View key={column.title} style={[styles.headerCell, { width: column.width }]}><Text style={styles.headerText}>{column.title}</Text></View>)}</View>
          {Array.from({ length: STACK_CARD_ROWS_PER_PAGE }, (_, rowIndex) => <PaperRow key={pageIndex * STACK_CARD_ROWS_PER_PAGE + rowIndex} row={pageRows[rowIndex]}/>)}
        </View>
        <View style={styles.footer}>
          <Text style={styles.footerText}>This Stack Card digitally generated consider as Original</Text>
          <Text style={styles.pageSerial}>{formatStackCardPageSerial(pageIndex + 1, pages.length)}</Text>
        </View>
      </Page>)}
  </Document>;
}
