import { describe, expect, it } from "vitest";
import {
  formatShipList,
  shipListFilename,
  type ShipListOrder,
} from "./ship-list";

const ananya: ShipListOrder = {
  orderCode: "HMU-2611-0042",
  firstName: "Ananya",
  lastName: "Sharma",
  mobile: "9810000001",
  altMobile: null,
  address: {
    line1: "12, Rose Apartments",
    line2: "MG Road",
    landmark: "Near Hanuman temple",
    city: "Jaipur",
    state: "Rajasthan",
    pin: "302001",
  },
  items: [
    {
      productName: "Square Box - Red",
      lengthMm: 200,
      widthMm: 200,
      heightMm: 105,
      quantity: 2,
    },
    {
      productName: "Pouch",
      lengthMm: null,
      widthMm: null,
      heightMm: null,
      quantity: 1,
    },
  ],
};

const rohit: ShipListOrder = {
  orderCode: "HMU-2611-0043",
  firstName: "Rohit",
  lastName: null,
  mobile: "9810000002",
  altMobile: "9810000003",
  address: {
    line1: "4 Park Street",
    line2: null,
    landmark: null,
    city: "Kolkata",
    state: "West Bengal",
    pin: "700016",
  },
  items: [
    {
      productName: "Gift hamper",
      lengthMm: 300,
      widthMm: null,
      heightMm: 150,
      quantity: 1,
    },
  ],
};

describe("formatShipList", () => {
  it("lists each order with name, contact, address and item sizes", () => {
    expect(formatShipList([ananya, rohit], "2026-11-23")).toBe(
      `Ready to ship - 23/11/2026 - 2 orders

1. HMU-2611-0042
Name: Ananya Sharma
Contact: 98100 00001
Address: 12, Rose Apartments, MG Road, Near Hanuman temple, Jaipur, Rajasthan 302001
Items:
- Square Box - Red | 20 × 20 × 10.5 cm | Qty 2
- Pouch | size not set | Qty 1

2. HMU-2611-0043
Name: Rohit
Contact: 98100 00002 / 98100 00003
Address: 4 Park Street, Kolkata, West Bengal 700016
Items:
- Gift hamper | 30 × ? × 15 cm | Qty 1
`,
    );
  });

  it("says 1 order, and copes with an empty queue", () => {
    expect(formatShipList([rohit], "2026-11-23")).toMatch(
      /^Ready to ship - 23\/11\/2026 - 1 order\n\n1\. /,
    );
    expect(formatShipList([], "2026-11-23")).toBe(
      "Ready to ship - 23/11/2026 - 0 orders\n",
    );
  });
});

describe("shipListFilename", () => {
  it("names the file by date", () => {
    expect(shipListFilename("2026-11-23")).toBe("ready-to-ship-2026-11-23.txt");
  });
});
