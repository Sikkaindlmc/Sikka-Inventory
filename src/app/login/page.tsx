import "./login.css";
import BrandPanel from "@/components/login/BrandPanel";
import LoginForm from "@/components/login/LoginForm";

export default function LoginPage() {
  return <main className="sikka-login-page">
    <BrandPanel/>
    <section className="sikka-login-form-side">
      <LoginForm/>
    </section>
  </main>;
}
