import Link from 'next/link'
import { cacheLife } from 'next/cache'
import type { ReactNode } from 'react'
import { isSitePath } from '@/content/text'
import { linkKind } from '@/lib/site/fields'
import { brandOf, derivedSettings } from '@/lib/site/settings'
import { keepUnits } from '@/lib/typeset'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { SocialLinks } from '@/ui/SocialLinks'
import { Wordmark } from '@/ui/Wordmark'
import { NewsletterForm } from './NewsletterForm'
import styles from './SiteFooter.module.css'

/** The year for the copyright line, cached so the footer stays in the static shell. */
async function copyrightYear(): Promise<number> {
  'use cache'
  cacheLife('days')
  return new Date().getFullYear()
}

/**
 * A footer link: a site address as <Link>, https, tel and mailto as <a>. An address of any other
 * kind (which the office refuses on saving; "//other.example" is another site, not a page of this
 * one) shows its words without a link, as the announcement does.
 */
function FooterLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  if (!linkKind(href)) return <span className={className}>{children}</span>
  return isSitePath(href) ? (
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
 * The full shop footer from the boards, on madras green deep with the inverse edge: the newsletter
 * sign-up, the three link columns (accordions on phones), customer care by phone, WhatsApp
 * (while it is offered) and email (Stitchford has no atelier to visit: STITCHFORD.md §8), the
 * store's pages on social media, the region and accepted payments, and the legal line with the
 * company, GSTIN, CIN and Grievance Officer required by the Consumer Protection (E-Commerce) Rules.
 * Every word and link is the store's live settings (Site, Menus and footer; Settings, Contact and legal, Policies),
 * cached in the static shell.
 */
export async function SiteFooter() {
  const [year, settings] = await Promise.all([copyrightYear(), getSettings()])
  const { contact } = settings
  const { clientServices, grievanceOfficer } = contact
  const { footer } = settings.menus
  const { phoneHref, whatsappHref } = derivedSettings(settings)

  return (
    <footer className={`inverse ${styles.footer}`}>
      <Selvedge inverse />
      <div className={styles.inner}>
        <div className={styles.top}>
          <NewsletterForm title={footer.newsletter.title} text={footer.newsletter.text} />
          <div className={styles.columns}>
            {footer.columns.map((column, c) => (
              <nav key={`${c}-${column.title}`} aria-labelledby={`footer-${slug(column.title)}`} className={styles.column}>
                <h2 id={`footer-${slug(column.title)}`} className={styles.columnTitle}>
                  {column.title}
                </h2>
                <ul>
                  {column.links.map((link, index) => (
                    <li key={`${index}-${link.href}`}>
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
          <a href={phoneHref} className={styles.quickLink}>
            Call us
          </a>
          {whatsappHref ? (
            <a href={whatsappHref} className={styles.quickLink}>
              Chat on WhatsApp
            </a>
          ) : (
            <a href={`mailto:${clientServices.email}`} className={styles.quickLink}>
              Email us
            </a>
          )}
        </div>
        <nav aria-label="Footer" className={styles.accordions}>
          {footer.columns.map((column, c) => (
            <details key={`${c}-${column.title}`} className={styles.accordion}>
              <summary className={styles.summary}>
                {column.title}
                <span className={styles.marker} aria-hidden="true" />
              </summary>
              <ul className={styles.accordionLinks}>
                {column.links.map((link, index) => (
                  <li key={`${index}-${link.href}`}>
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
            <span className={styles.contactLabel}>Customer care</span>
            <a href={phoneHref} className={styles.contactLink}>
              {clientServices.phone}
            </a>
            <span className={styles.contactNote}>{keepUnits(clientServices.hours)}</span>
          </div>
          {whatsappHref ? (
            <div className={styles.contactBlock}>
              <span className={styles.contactLabel}>WhatsApp</span>
              <a href={whatsappHref} className={styles.contactLink}>
                Chat with us
              </a>
              <span className={styles.contactNote}>We reply {settings.policies.promises.whatsappReply}</span>
            </div>
          ) : null}
          <div className={styles.contactBlock}>
            <span className={styles.contactLabel}>Email</span>
            <a href={`mailto:${clientServices.email}`} className={styles.contactLink}>
              {clientServices.email}
            </a>
            <span className={styles.contactNote}>We reply {settings.policies.promises.emailReply}</span>
          </div>
        </div>

        <SocialLinks links={settings.menus.social} />

        <div className={styles.phoneInfo}>
          <p>
            Customer care: {clientServices.phone}, {keepUnits(clientServices.hours)}.
          </p>
          <p>{footer.regionLine}</p>
          <p>{footer.acceptedPaymentsSentence}</p>
        </div>

        <div className={styles.bottom}>
          <p className={styles.mark}>
            <Wordmark brand={brandOf(settings)} ground="dark" named className={styles.wordmark} />
            <span>
              © {year} {contact.legalName}
            </span>
          </p>
          <p>{footer.regionLine}</p>
          <p className={styles.payments}>
            <span className="visually-hidden">{footer.acceptedPaymentsSentence}</span>
            {footer.acceptedPayments.map((method, index) => (
              <span key={`${index}-${method}`} className={styles.payment} aria-hidden="true">
                {method}
              </span>
            ))}
          </p>
        </div>

        <div className={styles.legal}>
          <span className={styles.legalWordmark}>
            <Wordmark brand={brandOf(settings)} ground="dark" />
          </span>
          <p>
            <span className={styles.phoneOnly}>© {year} </span>
            {contact.legalName}, {contact.registeredOffice}. GSTIN {contact.gstin}.{contact.cin ? ` CIN ${contact.cin}.` : null}{' '}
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
