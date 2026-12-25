# The dashboard of a workflow: what it has to do

Nothing on this page is built yet. The look is still being designed, and building starts only when the owner has agreed to the design. Until then this page keeps the requirements that must not be forgotten.

The dashboard shows what one workflow did over time, and has a page for each of its nodes. What each node shows is in [What each node shows](https://claude.ai/artifact/42DrUMUVsfdKeFixqraRJw), and how it fits into the code is in [How the dashboard fits into z8x](https://claude.ai/artifact/LwV6qMmuL4pxKqd8gUwV5F).

"Decided" is what the owner asked for. "Proposed" needs the owner's yes before it is built.

## 1. A filter on "Latest runs"

**Decided:** the list of runs on the dashboard can show all runs, only the successful ones, or only the failed ones.

- It covers every run of the chosen period, not only the page of the list that is open. The count under the list follows it, such as "1 to 5 of 10 runs".
- A run that has not ended is only under "All".

**Proposed:** "Failed" also shows runs that are "Done with errors", so nothing that went wrong is hidden. A run that a person stopped is only under "All".

## 2. A filter by path on Condition and Switch

**Decided:** the page of a node that splits the workflow can show only the lines that took one path.

| Node      | Choices                                                                        |
| --------- | ------------------------------------------------------------------------------ |
| Condition | All, True, False                                                               |
| Switch    | All, each case by the name the user gave it, and Default for what fits no case |

- A Switch can have many cases, so its list of cases can be typed into.
- The path is saved and compared by the id of the case, not by its name. A renamed case then keeps its older lines.
- It works together with the chosen period, and with showing only failures.

**Proposed:** a case that was deleted stays in the list while the period has lines that took it.

## 3. The search on the page of a node

The design has a search bar on the page of a node. What it looks through is **open**: the owner has not answered the proposal below.

**Proposed:** it is the same search for every node. It looks through the short lines of that node in the chosen period, and works together with the filters. Only the grey hint in the bar differs.

| Node                                                             | What a person can search for                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Google Form Trigger                                              | The email address of who answered                                              |
| Google Sheets Trigger, Add Row, Update Row, Find Rows, Read Rows | The row number, the sheet, the names of columns, as far as the line shows them |
| Send Email                                                       | The address, the subject                                                       |
| HTTP Request                                                     | The address, the status                                                        |

- There is no search bar where all lines read alike, such as Trigger manually, Schedule Trigger, Webhook Trigger and AI.
- It does not look through what opens in a popup, such as the answers of a form, the text of an AI or the cells of a row. That is deleted with its run after one to two months, so the same search would find less and less.

**To measure first:** searching for a part of a word in a year of lines of a busy workflow. Only a search for one exact person was measured, at about 0.15 seconds in 600,000 lines.

## 4. Text that is longer than its space, in the whole app

**Decided:** this holds for the dashboard and for every other page.

- Text that does not fit is cut, and ends in blue dots that set it apart from normal text.
- A click on it opens a popup with the whole text, from its start to its end.
- Text that fits looks normal, and nothing opens.

What follows from it:

- One shared part in `apps/web/components` does this, and every page uses it. No page cuts text in a way of its own. Today about 25 places use `truncate` or `line-clamp`, which cut the text and give no way to read the rest, such as the names in the list of workflows and in the list of runs.
- Whether text fits depends on the width of the screen, so it is checked in the browser, and again when the width changes.
- The dots can be reached and opened with the keyboard, and a screen reader says what they do.
- The dashboard saves the whole text of a line, also a long subject or error. Text that is cut before it is saved can never be shown in full.
- This popup is not the one for content that is deleted with its run. The text of a line stays for one year, so its popup works for one year.

**Proposed:** where the text stands in something that already reacts to a click, such as a row that opens a workflow, only the dots open the popup. A click on the rest does what it does today.

## Tests to write with it

- Each filter and the search give the same lines and the same count, on the first page and on later ones.
- Two workspaces: neither finds the other's lines, with any filter or search.
- A renamed case keeps its lines.
- Text that fits has no dots. The same text on a narrow screen has them, and the popup shows all of it.
