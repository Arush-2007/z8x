import type { JsonObject } from "@z8x/core/contracts";

interface TrialStep {
  id: string;
  tab: "Orders" | "Chips";
  name: string;
  settings: JsonObject;
}

const is = (column: string, compareTo: string) => ({
  column,
  operator: "equals",
  compareTo,
});

/** What is new since the first trial, in the order in which it runs. */
export const TRIAL: TrialStep[] = [
  {
    id: "table_column",
    tab: "Chips",
    name: "NEW_COLUMN_IN_TABLE",
    settings: {
      action: "add",
      values: { TASK: "Polish", COST: "2500", SUPPLIER: "Sun Traders" },
      newColumns: ["SUPPLIER"],
    },
  },
  {
    id: "new_columns",
    tab: "Orders",
    name: "ADD_WITH_NEW_COLUMNS",
    settings: {
      action: "add",
      values: {
        NAME: "New Bottom",
        PHONE: "9000000021",
        STATUS: "New",
        EMAIL: "bottom@example.com",
        COMPANY: "Bottom Ltd",
      },
      newColumns: ["EMAIL", "COMPANY"],
      serialNumbers: [{ column: "ORDER NO", start: "0001" }],
      ifThere: "skip",
      matchBy: "PHONE",
    },
  },
  {
    id: "top",
    tab: "Orders",
    name: "ADD_AT_TOP",
    settings: {
      action: "add",
      values: { NAME: "New Top", PHONE: "9000000022", STATUS: "New" },
      position: "top",
      serialNumbers: [{ column: "ORDER NO", start: "0001" }],
      ifThere: "skip",
      matchBy: "PHONE",
    },
  },
  {
    id: "duplicate_skip",
    tab: "Orders",
    name: "SKIP_DUPLICATE",
    settings: {
      action: "add",
      values: { NAME: "MISTAKE", PHONE: "9000000001" },
      ifThere: "skip",
      matchBy: "PHONE",
    },
  },
  {
    id: "duplicate_update",
    tab: "Orders",
    name: "UPDATE_DUPLICATE",
    settings: {
      action: "add",
      // The note of the first row is empty, so the status must stay as it is.
      values: {
        PHONE: "9000000002",
        STATUS: "@<duplicate_skip.row.NOTE>@",
        NOTE: "updated, not added",
      },
      ifThere: "update",
      matchBy: "PHONE",
    },
  },
  {
    id: "update",
    tab: "Orders",
    name: "UPDATE_KEEPS_OLD_VALUE",
    settings: {
      action: "update",
      updateConditions: [is("PHONE", "9000000003")],
      values: {
        NAME: "@<duplicate_skip.row.NOTE>@",
        NOTE: "the name stayed",
      },
    },
  },
  {
    id: "remove",
    tab: "Orders",
    name: "DELETE_ROW",
    settings: {
      action: "delete",
      deleteConditions: [is("NOTE", "delete me")],
    },
  },
  {
    id: "every",
    tab: "Orders",
    name: "ADD_AFTER_EVERY_MATCH",
    settings: {
      action: "add",
      values: { NAME: "Follow-up", STATUS: "Later" },
      position: "under-group",
      groupConditions: [is("STATUS", "Urgent")],
      insertAfter: "every",
    },
  },
  {
    id: "format_orders",
    tab: "Orders",
    name: "FORMAT_ORDERS",
    settings: {
      action: "format",
      columnFormats: [
        {
          column: "AMOUNT",
          type: "currency",
          amountsAs: "other",
          symbol: "€",
          bold: true,
        },
        { column: "DISTANCE", type: "unit", unit: "km", italic: true },
      ],
      rowFormats: [
        {
          rows: "heading",
          background: "#1F3864",
          textColour: "#FFFFFF",
          bold: true,
        },
        {
          rows: "matching",
          conditions: [is("STATUS", "Urgent")],
          background: "#F4CCCC",
        },
        {
          rows: "matching",
          conditions: [is("STATUS", "Later")],
          columns: ["NAME"],
          textColour: "#7F6000",
          underline: true,
        },
      ],
    },
  },
  {
    id: "format_table",
    tab: "Chips",
    name: "RUPEES_IN_TABLE",
    settings: {
      action: "format",
      columnFormats: [{ column: "COST", type: "currency" }],
    },
  },
];
