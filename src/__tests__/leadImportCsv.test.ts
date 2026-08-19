import { parseCSV } from "../utils/readCsv";

describe("lead CSV parsing", () => {
  it("accepts title-cased, spreadsheet-style headers and a UTF-8 BOM", async () => {
    const rows = await parseCSV(
      Buffer.from(
        "\uFEFFFull Name,Email Address,Phone Number,Company Name,Lead Status,Assigned To ID,Notes\n" +
          "Jane Doe,jane@example.com,9876543210,Acme,NEW,user_123,Interested in a demo\n"
      )
    );

    expect(rows).toEqual([
      {
        name: "Jane Doe",
        email: "jane@example.com",
        phone: "9876543210",
        company: "Acme",
        city: undefined,
        source: undefined,
        status: "NEW",
        assignedToId: "user_123",
        tags: undefined,
        note: "Interested in a demo",
      },
    ]);
  });
});
