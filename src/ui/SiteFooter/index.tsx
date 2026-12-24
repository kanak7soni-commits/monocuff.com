import Link from 'next/link'
import { cacheLife } from 'next/cache'
import type { ReactNode } from 'react'
import { isSitePath } from '@/content/text'
import { linkKind } from '@/lib/site/link-kind'
import { linksOn } from '@/lib/site/menus'
import { brandOf, derivedSettings, type MenusSettings } from '@/lib/site/settings'
import { istParts } from '@/lib/dates'
import { getSettings } from '@/server/site'
import { Selvedge } from '@/ui/Selvedge'
import { SocialLinks } from '@/ui/SocialLinks'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import { NewsletterForm } from './NewsletterForm'
import styles from './SiteFooter.module.css'

/** The year for the copyright line, cached so the footer stays in the static shell. */
async function copyrightYear(): Promise<number> {
  'use cache'
  cacheLife('days')
  return istParts(new Date()).year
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

/**
 * The full shop footer from the boards, on madras green deep with the inverse edge: the newsletter
 * sign-up (while it is offered), up to four link columns (accordions on phones), customer care by phone, WhatsApp
 * (while it is offered) and email (Stitchford has no atelier to visit: STITCHFORD.md §8), the
 * store's pages on social media, the region and accepted payments, and the legal line with the
 * company, GSTIN, CIN and Grievance Officer required by the Consumer Protection (E-Commerce) Rules.
 * Every word and link is the store's live settings (Site, Menus and footer; Settings, Contact and legal, Policies),
 * cached in the static shell.
 */
export async function SiteFooter({ menus }: { menus?: MenusSettings } = {}) {
  const [year, settings] = await Promise.all([copyrightYear(), getSettings()])
  const { contact } = settings
  const { clientServices, grievanceOfficer } = contact
  const { footer, social } = menus ?? settings.menus
  const { phoneHref, whatsappHref, hours, hoursAlone } = derivedSettings(settings)
  const columnsOn = (screen: 'computers' | 'phones') => footer.columns.map((column) => ({ ...column, links: linksOn(screen, column.links) })).filter((column) => column.links.length > 0)
  const columns = columnsOn('computers')
  const accordions = columnsOn('phones')

  return (
    <footer className={`inverse ${styles.footer}`}>
      <Selvedge inverse />
      <div className={styles.inner}>
        <div className={styles.top} data-columns={columns.length}>
          {footer.newsletter.on ? <NewsletterForm title={footer.newsletter.title} text={footer.newsletter.text} /> : null}
          <div className={styles.columns}>
            {columns.map((column, c) => (
              <nav key={c} aria-labelledby={`footer-column-${c + 1}`} className={styles.column}>
                <h2 id={`footer-column-${c + 1}`} className={styles.columnTitle}>
                  <Typeset text={column.title} />
                </h2>
                <ul>
                  {column.links.map((link, index) => (
                    <li key={`${index}-${link.href}`}>
                      <FooterLink href={link.href} className={styles.columnLink}>
                        <Typeset text={link.label} />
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
              Chat with us on WhatsApp
            </a>
          ) : (
            <a href={`mailto:${clientServices.email}`} className={styles.quickLink}>
              Email us
            </a>
          )}
        </div>
        <nav aria-label="Footer" className={styles.accordions}>
          {accordions.map((column, c) => (
            <details key={c} className={styles.accordion}>
              <summary className={styles.summary}>
                <Typeset text={column.title} />
                <span className={styles.marker} aria-hidden="true" />
              </summary>
              <ul className={styles.accordionLinks}>
                {column.links.map((link, index) => (
                  <li key={`${index}-${link.href}`}>
                    <FooterLink href={link.href} className={styles.columnLink}>
                      <Typeset text={link.label} />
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
              <Typeset text={clientServices.phone} />
            </a>
            <span className={styles.contactNote}>
              <Typeset text={hoursAlone} />
            </span>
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

        <SocialLinks links={social} />

        <div className={styles.phoneInfo}>
          <p>
            <Typeset text={`Customer care: ${clientServices.phone}, ${hours}.`} />
          </p>
          {footer.regionLine ? <p>{footer.regionLine}</p> : null}
          {footer.acceptedPaymentsSentence ? <p>{footer.acceptedPaymentsSentence}</p> : null}
        </div>

        <div className={styles.bottom}>
          <p className={styles.mark}>
            <Wordmark brand={brandOf(settings)} ground="dark" named className={styles.wordmark} />
            <span>
              © {year} {contact.legalName}
            </span>
          </p>
          {footer.regionLine ? <p>{footer.regionLine}</p> : null}
          {/* Read as the sentence; without one, the marks themselves are read. */}
          <p className={styles.payments}>
            {footer.acceptedPaymentsSentence ? <span className="visually-hidden">{footer.acceptedPaymentsSentence}</span> : null}
            {footer.acceptedPayments.map((method, index) => (
              <span key={`${index}-${method}`} className={styles.payment} aria-hidden={footer.acceptedPaymentsSentence ? true : undefined}>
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
