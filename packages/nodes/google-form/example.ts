const answered = (body: object) => ({ status: 200, headers: {}, body });

export default {
  settings: { formId: "1FoRmFoRmFoRmFoRmFoRmFoRmFoRmFoRm" },
  looks: {
    first: answered({}),
    // What was sent since, and then the form with its questions.
    later: [
      answered({
        responses: [
          {
            responseId: "response-1",
            createTime: "2100-01-01T09:00:00.123456Z",
            respondentEmail: "asha@example.com",
            answers: {
              "1a2b": { textAnswers: { answers: [{ value: "Asha" }] } },
              "3c4d": {
                textAnswers: {
                  answers: [{ value: "Swift" }, { value: "Baleno" }],
                },
              },
            },
          },
        ],
      }),
      answered({
        info: { title: "Test drive" },
        items: [
          { title: "Name", questionItem: { question: { questionId: "1a2b" } } },
          {
            title: "Cars",
            questionItem: {
              question: {
                questionId: "3c4d",
                choiceQuestion: { type: "CHECKBOX" },
              },
            },
          },
        ],
      }),
    ],
  },
  output: {
    formId: "1FoRmFoRmFoRmFoRmFoRmFoRmFoRmFoRm",
    formTitle: "Test drive",
    responseId: "response-1",
    timestamp: "2100-01-01T09:00:00.123Z",
    respondentEmail: "asha@example.com",
    answers: { "1a2b": "Asha", "3c4d": ["Swift", "Baleno"] },
    questions: [
      { id: "1a2b", title: "Name" },
      { id: "3c4d", title: "Cars" },
    ],
  },
  badSettings: { formId: "my form" },
};
