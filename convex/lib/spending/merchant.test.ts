import { describe, expect, test } from "vitest";
import { merchantKey, normalisePattern } from "./merchant";

// Made-up descriptions in the style of Singapore card and bank statements.
// No real statement data. Tune against the real sheet in the backfill part.
const CASES: Array<[string, string]> = [
  // Ride hailing and food delivery: the ride code must go.
  ["GRAB* A-6XZ12 SINGAPORE SG", "GRAB"],
  ["GRAB* A-7QW34 SINGAPORE SG", "GRAB"],
  ["GRAB*GRABFOOD SINGAPORE SG", "GRAB GRABFOOD"],
  ["GOJEK SINGAPORE SG", "GOJEK"],
  ["FOODPANDA SINGAPORE SG", "FOODPANDA"],
  ["DELIVEROO SINGAPORE SG", "DELIVEROO"],
  // Groceries and retail with branch names.
  ["NTUC FAIRPRICE - TAMPINES SINGAPORE", "NTUC FAIRPRICE TAMPINES"],
  ["COLD STORAGE - JEWEL SINGAPORE SG", "COLD STORAGE JEWEL"],
  ["7-ELEVEN 1234 SINGAPORE SG", "7-ELEVEN"],
  ["SHENG SIONG SUPERMARKET SINGAPORE", "SHENG SIONG SUPERMARKET"],
  ["UNIQLO SG - 313 SOMERSET SINGAPORE", "UNIQLO 313 SOMERSET"],
  ["M&S ION ORCHARD SINGAPORE SG", "M&S ION ORCHARD"],
  // Online shopping.
  ["SHOPEE SINGAPORE MP SINGAPORE SG", "SHOPEE MP"],
  ["LAZADA SINGAPORE PTE LTD SINGAPORE SG", "LAZADA PTE LTD"],
  ["AMAZON.SG SINGAPORE SG", "AMAZON.SG"],
  ["AMZN MKTP US*2K4AB12C3 SEATTLE US", "AMZN MKTP US SEATTLE"],
  // Subscriptions with phone numbers, refs and country codes.
  ["NETFLIX.COM 866-579-7172 NL", "NETFLIX.COM"],
  ["APPLE.COM/BILL 866-712-7753 IE", "APPLE.COM BILL"],
  ["SPOTIFY P1A2B3C4D5 STOCKHOLM SE", "SPOTIFY STOCKHOLM"],
  ["GOOGLE *YOUTUBEPREMIUM G.CO/HELPPAY# GB", "GOOGLE YOUTUBEPREMIUM G.CO HELPPAY"],
  ["OPENAI *CHATGPT SUBSCR OPENAI.COM US", "OPENAI CHATGPT SUBSCR OPENAI.COM"],
  // Transport and bills.
  ["BUS/MRT 123456789 SINGAPORE SG", "BUS MRT"],
  ["SP DIGITAL PTE LTD SINGAPORE SG", "SP DIGITAL PTE LTD"],
  ["SINGTEL-MOBILE 88812345 SINGAPORE", "SINGTEL-MOBILE"],
  // Card lines that are not purchases.
  ["PAYMENT - THANK YOU", "PAYMENT THANK YOU"],
  ["CCY CONVERSION FEE", "CCY CONVERSION FEE"],
  ["CASH REBATE", "CASH REBATE"],
  // Printed dates and bank account lines.
  ["KOPITIAM 12/11 SINGAPORE", "KOPITIAM"],
  ["PAYNOW TRANSFER 2026-11-03 OTHR", "PAYNOW TRANSFER OTHR"],
  ["  starbucks   coffee   singapore  sg ", "STARBUCKS COFFEE"],
];

describe("merchantKey", () => {
  test("has 30 cases", () => {
    expect(CASES).toHaveLength(30);
  });

  test.each(CASES)("%j → %j", (description, expected) => {
    expect(merchantKey(description)).toBe(expected);
  });

  test("gives one key for two rides on different days", () => {
    expect(merchantKey("GRAB* A-6XZ12 SINGAPORE SG")).toBe(
      merchantKey("GRAB* A-9KK77 SINGAPORE SG"),
    );
  });

  test("keeps a lone foreign country code that is the whole name", () => {
    expect(merchantKey("US")).toBe("US");
  });

  test("joins apostrophes", () => {
    expect(merchantKey("MCDONALD'S - BEDOK SINGAPORE SG")).toBe("MCDONALDS BEDOK");
  });

  test("returns an empty key for a reference-only line", () => {
    expect(merchantKey("123456789")).toBe("");
  });
});

describe("merchantKey: wallet, amount and store suffixes", () => {
  test.each([
    ["SAMPLE BOOKS TAMPINES (Apple Pay 1234)", "SAMPLE BOOKS TAMPINES"],
    ["SAMPLE CAFE GOOGLE PAY 9876", "SAMPLE CAFE"],
    ["CCY CONVERSION FEE SGD 12.74", "CCY CONVERSION FEE"],
    ["SAMPLE MART -123 BEDOK", "SAMPLE MART BEDOK"],
    ["SAMPLE BURGER 912345", "SAMPLE BURGER"],
  ])("%j → %j", (description, expected) => {
    expect(merchantKey(description)).toBe(expected);
  });

  test("the same shop paid by card and by phone wallet gives one key", () => {
    expect(merchantKey("SAMPLE BOOKS (Apple Pay 1234)")).toBe(merchantKey("SAMPLE BOOKS"));
  });
});

describe("normalisePattern", () => {
  test("upper-cases and collapses spaces", () => {
    expect(normalisePattern("  ntuc   fairprice ")).toBe("NTUC FAIRPRICE");
  });
});
