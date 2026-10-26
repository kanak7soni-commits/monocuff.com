import Link from 'next/link'
import { cacheLife } from 'next/cache'
import type { ReactNode } from 'react'
import { store } from '@/theme/store'
import { Selvedge } from '@/ui/Selvedge'
import { NewsletterForm } from './NewsletterForm'
import styles from './SiteFooter.module.css'

/** The year for the copyright line, cached so the footer stays in the static shell. */
async function copyrightYear(): Promise<number> {
  'use cache'
  cacheLife('days')
  return new Date().getFullYear()
}

function FooterLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith('/') ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} className={className}>
      {children}
    </a>
  )
}

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

/**
 * The full shop footer from the boards, on indigo deep with the inverse selvedge: the newsletter
 * sign-up, the three link columns (accordions on phones), client services by phone, WhatsApp and
 * at the atelier, the region and accepted payments, and the legal line with the company, GSTIN
 * and Grievance Officer required by the Consumer Protection (E-Commerce) Rules.
 */
export async function SiteFooter() {
  const year = await copyrightYear()
  const { clientServices, grievanceOfficer, footer } = store

  return (
    <footer className={`inverse ${styles.footer}`}>
      <Selvedge inverse />
      <div className={styles.inner}>
        <div className={styles.top}>
          <NewsletterForm />
          <div className={styles.columns}>
            {footer.columns.map((column) => (
              <nav key={column.title} aria-labelledby={`footer-${slug(column.title)}`} className={styles.column}>
                <h2 id={`footer-${slug(column.title)}`} className={styles.columnTitle}>
                  {column.title}
                </h2>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <FooterLink href={link.href} className={styles.columnLink}>
                        {link.label}
                      </FooterLink>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        {/* Phones: two quick routes to a person, then the columns as accordions. */}
        <div className={styles.quick}>
          <a href={clientServices.phoneHref} className={styles.quickLink}>
            Call us
          </a>
          <a href={clientServices.whatsappHref} className={styles.quickLink}>
            Chat on WhatsApp
          </a>
        </div>
        <nav aria-label="Footer" className={styles.accordions}>
          {footer.columns.map((column) => (
            <details key={column.title} className={styles.accordion}>
              <summary className={styles.summary}>
                {column.title}
                <span className={styles.marker} aria-hidden="true" />
              </summary>
              <ul className={styles.accordionLinks}>
                {column.links.map((link) => (
                  <li key={link.href}>
                    <FooterLink href={link.href} className={styles.columnLink}>
                      {link.label}
                    </FooterLink>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </nav>

        <div className={styles.contact}>
          <div className={styles.contactBlock}>
            <span className={styles.contactLabel}>Speak to a client advisor</span>
            <a href={clientServices.phoneHref} className={styles.contactLink}>
              {clientServices.phone}
            </a>
            <span className={styles.contactNote}>{clientServices.hours}</span>
          </div>
          <div className={styles.contactBlock}>
            <span className={styles.contactLabel}>On WhatsApp</span>
            <a href={clientServices.whatsappHref} className={styles.contactLink}>
              Chat with a client advisor
            </a>
            <span className={styles.contactNote}>We reply within the hour during opening times</span>
          </div>
          <div className={styles.contactBlock}>
            <span className={styles.contactLabel}>Visit the atelier</span>
            <Link href="/help/contact#atelier" className={styles.contactLink}>
              {store.atelier.shortAddress}
            </Link>
            <span className={styles.contactNote}>Fittings in person, or by video from anywhere in India</span>
          </div>
        </div>

        <div className={styles.phoneInfo}>
          <p>
            Client advisors: {clientServices.phone}, {clientServices.hours}.
          </p>
          <p>{footer.regionLine}</p>
          <p>{footer.acceptedPaymentsSentence}</p>
        </div>

        <div className={styles.bottom}>
          <p className={styles.mark}>
            <span className={styles.wordmark}>{store.wordmark}</span>
            <span>
              © {year} {store.legalName}
            </span>
          </p>
          <p>{footer.regionLine}</p>
          <p className={styles.payments}>
            <span className="visually-hidden">{footer.acceptedPaymentsSentence}</span>
            {footer.acceptedPayments.map((method) => (
              <span key={method} className={styles.payment} aria-hidden="true">
                {method}
              </span>
            ))}
          </p>
        </div>

        <div className={styles.legal}>
          <span className={styles.legalWordmark} aria-hidden="true">
            {store.wordmark}
          </span>
          <p>
            <span className={styles.phoneOnly}>© {year} </span>
            {store.legalName}, {store.registeredOffice}. GSTIN {store.gstin}.{' '}
            <span className={styles.grievance}>
              Grievance Officer: {grievanceOfficer.name}, <a href={`mailto:${grievanceOfficer.email}`}>{grievanceOfficer.email}</a>,{' '}
              <span className={styles.nowrap}>{grievanceOfficer.phone}</span>.
            </span>
          </p>
        </div>
      </div>
    </footer>
  )
}
