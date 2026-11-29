import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="today-footer">
      <div className="today-wrap today-footer-inner">
        <p>PharmaPatrika · India’s daily life-science jobs &amp; classifieds.</p>
        <div>
          <Link href="/jobs">Find jobs</Link>
          <Link href="/companies">Companies</Link>
          <Link href="/alerts">Email alerts</Link>
          <Link href="/roles">Career paths</Link>
        </div>
      </div>
    </footer>
  );
}
