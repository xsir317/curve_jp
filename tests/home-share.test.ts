import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as site from "../src/web/site-metadata.ts";

test("首页分享卡使用公开的方形 PNG 和站点文案", () => {
  const card = site.homeOpenGraph;
  assert.equal(card.title, site.siteMetadata.title);
  assert.equal(card.description, site.siteMetadata.description);
  assert.deepEqual(card.images, [{
    url: "https://curve.ku10.com/curve-share.png",
    width: 512,
    height: 512,
    type: "image/png",
    alt: "Curve 日语学习标志",
  }]);
  const png = readFileSync(new URL("../public/curve-share.png", import.meta.url));
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.readUInt32BE(16), card.images[0].width);
  assert.equal(png.readUInt32BE(20), card.images[0].height);
});
