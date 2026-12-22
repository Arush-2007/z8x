# z8x

z8x is a workflow automation platform. A workflow starts when something happens, such as a form being submitted, a time being reached or a row changing in a sheet, and then runs its steps in order: look something up, decide, ask a person, send a message.

Each published workflow is a version that never changes. Each run is a row in Postgres, and its results are saved around every outside action, so a crash continues the run instead of repeating it.

Built by Arav Jain, with help from Claude.
