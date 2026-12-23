import Link from 'next/link'
import { Fragment } from 'react'
import { isSitePath, parseInline, type TextRun } from '@/content/text'
import { linkKind } from '@/lib/site/link-kind'
import { Typeset } from '@/ui/Typeset'

export interface InlineTextProps {
  /** Text that may hold links written as [label](href), **bold** and _italic_. */
  text: string
}

/**
 * Text with its [label](href) links: site paths as `<Link>`, and https:, tel: and mailto:
 * addresses as plain `<a>` (https: links open in the same tab). An address of any other kind
 * (which the office refuses on saving) shows its words without a link. **Bold** and _italic_ words
 * are set so, in a link's words too.
 */
export function InlineText({ text }: InlineTextProps) {
  return (
    <>
      {parseInline(text).map((run, index) => {
        if (run.kind === 'text') return <StyledText key={index} run={run} />
        const words = (run.runs ?? [{ text: run.text }]).map((part, i) => <StyledText key={i} run={part} />)
        if (!linkKind(run.href)) return <Fragment key={index}>{words}</Fragment>
        return isSitePath(run.href) ? (
          <Link key={index} href={run.href}>
            {words}
          </Link>
        ) : (
          <a key={index} href={run.href}>
            {words}
          </a>
        )
      })}
    </>
  )
}

function StyledText({ run }: { run: TextRun }) {
  const words = <Typeset text={run.text} />
  const slanted = run.italic ? <em>{words}</em> : words
  return run.bold ? <strong>{slanted}</strong> : slanted
}
