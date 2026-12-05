import { Boxes, ChartNoAxesCombined, MapPinned } from "lucide-react";

const features = [
  { icon: Boxes, label: "Real-Time Stock Management" },
  { icon: MapPinned, label: "Plant and BIN-Wise Inventory Tracking" },
  { icon: ChartNoAxesCombined, label: "Smart Stack Card Reports" }
];

export default function BrandPanel() {
  return <section className="sikka-login-brand" aria-label="SIKKA Inventory">
    <div className="sikka-login-brand-top">
      <div className="sikka-login-brand-logo"><img src="/logo.jpg" alt="SIKKA logo"/></div>
      <span className="sikka-login-wordmark">SIKKA</span>
    </div>
    <div className="sikka-login-brand-copy">
      <p className="sikka-login-eyebrow">Inventory Control, Made Clear</p>
      <h1 className="sikka-login-brand-heading">SIKKA Inventory Management System</h1>
      <p className="sikka-login-brand-description">Smart Inventory Management and Stock Verification Platform.</p>
      <ul className="sikka-login-features">
        {features.map(({ icon: Icon, label }) => <li key={label} className="sikka-login-feature">
          <span className="sikka-login-feature-icon"><Icon size={19} aria-hidden="true"/></span>
          <span>{label}</span>
        </li>)}
      </ul>
    </div>
    <p className="sikka-login-brand-footer">© SIKKA. All Rights Reserved.</p>
  </section>;
}
