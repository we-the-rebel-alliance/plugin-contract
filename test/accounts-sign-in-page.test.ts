import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { signInPage, TOQAN_BRAND } from "../src/accounts.ts"

/** The page as a person receives it: one HTML document and nothing it has to fetch or run. */
describe("signInPage", () => {
  test("the default page carries the brand's name, both marks and no other product", () => {
    const page = signInPage({ title: "Waiting for Google sign-in", body: "Finish the sign-in in the tab that opened." })
    assert.match(page, /^<!doctype html>/)
    assert.ok(page.includes(TOQAN_BRAND.name))
    assert.ok(page.includes(TOQAN_BRAND.markLight))
    assert.ok(page.includes(TOQAN_BRAND.markDark))
    assert.match(page, /class="mark mark-light" role="img" alt="toqan" aria-label="toqan"/)
    assert.match(page, /class="mark mark-dark" role="img" alt="toqan" aria-label="toqan"/)
    assert.match(page, /@media \(prefers-color-scheme:dark\)/)
    assert.equal(page.toLowerCase().includes("jelly"), false)
  })

  test("the page fetches nothing and runs nothing", () => {
    const page = signInPage({ title: "Waiting for sign-in", body: "Come back when the other tab is done." })
    assert.equal(/<script\b/i.test(page), false)
    assert.equal(/<(?:link|img|iframe|object|embed)\b/i.test(page), false)
    assert.equal(/\b(?:src|href)=/i.test(page), false)
    assert.equal(/@import|url\(/i.test(page), false)
    assert.equal(/https?:\/\//.test(page.replaceAll('xmlns="http://www.w3.org/2000/svg"', "")), false)
  })

  test("the title and body are escaped as text, never markup", () => {
    const page = signInPage({
      title: '<script>alert("sign in")</script>',
      body: "Fish & chips <b>now</b>",
    })
    assert.equal(page.includes("<script>"), false)
    assert.equal(page.includes("<b>now</b>"), false)
    assert.ok(page.includes("&lt;script&gt;alert(&quot;sign in&quot;)&lt;/script&gt;"))
    assert.ok(page.includes("Fish &amp; chips &lt;b&gt;now&lt;/b&gt;"))
  })

  test("a brand replaces the default whole", () => {
    const brand = {
      name: "Acme",
      markLight: '<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="#fff"/></svg>',
      markDark: '<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="#000"/></svg>',
    }
    const page = signInPage({ title: "Waiting for sign-in", body: "Come back when the other tab is done.", brand })
    assert.ok(page.includes(brand.markLight))
    assert.ok(page.includes(brand.markDark))
    assert.match(page, /alt="Acme" aria-label="Acme"/)
    assert.equal(page.includes(TOQAN_BRAND.markLight), false)
    assert.equal(page.includes(TOQAN_BRAND.markDark), false)
    assert.equal(page.includes(TOQAN_BRAND.name), false)
  })

  test("a brand name cannot break out of its attribute", () => {
    const page = signInPage({
      title: "Waiting for sign-in",
      body: "Come back when the other tab is done.",
      brand: { name: 'Acme" onload="x', markLight: "<svg></svg>", markDark: "<svg></svg>" },
    })
    assert.equal(page.includes('alt="Acme" onload="x"'), false)
    assert.ok(page.includes('alt="Acme&quot; onload=&quot;x"'))
  })
})
