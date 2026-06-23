/**
 * lib/rx-pdf.ts
 *
 * Renders an immutable prescription row into an A4 HTML document and opens the
 * OS print/share dialog (expo-print) so the doctor can save it as a PDF or
 * share it. The PDF is regenerated on demand from the frozen row — the row is
 * the source of truth, not a stored file — so it stays reproducible forever.
 *
 * Uses ONLY expo-print (already a dependency): Print.printAsync opens the native
 * print sheet, whose "Save as PDF" destination is the export path on both iOS
 * and Android. No extra native module / dev-client rebuild is required.
 */

import * as Print from 'expo-print';
import { colors } from './theme';
import { directionsText, doseColumnText } from './rx-format';
import type { PrescriptionWithItems } from './api/prescriptions';

/** Escape user-supplied text before interpolating into the HTML template. */
function esc(s: string | null | undefined): string {
  if (!s) return '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ageFromDob(dob: string | null): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 200 ? age : null;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString();
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Build the full HTML for a prescription PDF. Exported for reuse/testing. */
export function buildPrescriptionHtml(rx: PrescriptionWithItems): string {
  const age = ageFromDob(rx.patientDob);
  const patientMeta = [
    age != null ? `${age} yrs` : null,
    rx.patientGender ? cap(rx.patientGender) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const clinicHeader = rx.clinicName || rx.doctorName;
  const clinicSub = [esc(rx.clinicAddress), esc(rx.clinicPhone)].filter(Boolean).join(' · ');

  const docLine = [
    `Dr. ${esc(rx.doctorName)}`,
    esc(rx.doctorSpecialty),
    rx.doctorRegistrationNumber
      ? `Reg. No. ${esc(rx.doctorRegistrationNumber)}${rx.doctorCouncil ? ` (${esc(rx.doctorCouncil)})` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' &nbsp;•&nbsp; ');

  const rows = rx.items
    .map(
      (it, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td>
            <div class="med-name">${esc(it.name)}</div>
            ${doseColumnText(it) ? `<div class="med-dose">${esc(doseColumnText(it))}</div>` : ''}
          </td>
          <td class="dir">${esc(directionsText(it)) || '&mdash;'}</td>
        </tr>`,
    )
    .join('');

  const section = (label: string, value: string | null) =>
    value ? `<div class="block"><div class="block-label">${label}</div><div class="block-body">${esc(value)}</div></div>` : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, "Helvetica Neue", Roboto, sans-serif;
    color: ${colors.text};
    margin: 0;
    padding: 40px 44px;
    font-size: 13px;
    line-height: 1.5;
  }
  .header { border-bottom: 2px solid ${colors.primary}; padding-bottom: 16px; }
  .clinic { font-size: 22px; font-weight: 700; color: ${colors.primary}; letter-spacing: -0.3px; }
  .clinic-sub { color: ${colors.textMuted}; margin-top: 4px; font-size: 12px; }
  .doc { margin-top: 10px; font-size: 12px; color: ${colors.text}; }
  .pt {
    display: flex; justify-content: space-between; align-items: flex-end;
    margin-top: 22px; padding-bottom: 14px; border-bottom: 1px solid ${colors.border};
  }
  .pt-name { font-size: 16px; font-weight: 600; }
  .pt-meta { color: ${colors.textMuted}; font-size: 12px; margin-top: 2px; }
  .label { color: ${colors.textSubtle}; font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; }
  .date { text-align: right; }
  .rx { font-size: 26px; font-weight: 700; color: ${colors.primary}; margin: 22px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  th {
    text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px;
    color: ${colors.textSubtle}; border-bottom: 1px solid ${colors.border}; padding: 8px 8px;
  }
  td { padding: 11px 8px; border-bottom: 1px solid ${colors.border}; vertical-align: top; }
  td.num { color: ${colors.textSubtle}; width: 22px; }
  td.dir { color: ${colors.textMuted}; }
  .med-name { font-weight: 600; }
  .med-dose { color: ${colors.textMuted}; font-size: 12px; margin-top: 2px; }
  .block { margin-top: 18px; }
  .block-label { color: ${colors.textSubtle}; font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; }
  .block-body { margin-top: 4px; white-space: pre-wrap; }
  .footer {
    margin-top: 40px; padding-top: 14px; border-top: 1px solid ${colors.border};
    color: ${colors.textSubtle}; font-size: 10px; line-height: 1.6;
  }
  .sign { margin-top: 40px; text-align: right; }
  .sign-name { font-weight: 600; color: ${colors.text}; font-size: 13px; }
  .sign-sub { color: ${colors.textMuted}; font-size: 11px; }
</style>
</head>
<body>
  <div class="header">
    <div class="clinic">${esc(clinicHeader)}</div>
    ${clinicSub ? `<div class="clinic-sub">${clinicSub}</div>` : ''}
    <div class="doc">${docLine}</div>
  </div>

  <div class="pt">
    <div>
      <div class="label">Patient</div>
      <div class="pt-name">${esc(rx.patientName) || 'Patient'}</div>
      ${patientMeta ? `<div class="pt-meta">${patientMeta}</div>` : ''}
    </div>
    <div class="date">
      <div class="label">Date</div>
      <div class="pt-name">${fmtDate(rx.issuedAt)}</div>
    </div>
  </div>

  <div class="rx">&#8478;</div>
  <table>
    <thead>
      <tr><th>#</th><th>Medicine</th><th>Directions</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  ${section('Diagnosis', rx.diagnosis)}
  ${section('Advice', rx.advice)}
  ${section('Follow-up', rx.followUpOn ? fmtDate(rx.followUpOn) : null)}

  <div class="sign">
    <div class="sign-name">Dr. ${esc(rx.doctorName)}</div>
    ${rx.doctorRegistrationNumber ? `<div class="sign-sub">Reg. No. ${esc(rx.doctorRegistrationNumber)}</div>` : ''}
  </div>

  <div class="footer">
    Digitally issued via Sensera — no physical signature required.<br/>
    Verification ID: ${esc(rx.contentHash.slice(0, 16))} · Issued ${fmtDate(rx.issuedAt)}
  </div>
</body>
</html>`;
}

/** Render the prescription and open the OS print/save-as-PDF/share sheet. */
export async function downloadPrescriptionPdf(rx: PrescriptionWithItems): Promise<void> {
  await Print.printAsync({ html: buildPrescriptionHtml(rx) });
}
