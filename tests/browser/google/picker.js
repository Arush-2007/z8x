// Stands in for Google's file picker, which lies above the page in a frame.
class DocsView {
  constructor(view) {
    this.told = [view];
  }
  setMimeTypes(types) {
    this.told.push(types);
    return this;
  }
  setMode(mode) {
    this.told.push(mode);
    return this;
  }
  setIncludeFolders() {
    return this;
  }
  setEnableDrives() {
    this.told.push("drives");
    return this;
  }
}

class PickerBuilder {
  told = { views: [] };

  setAppId = (appId) => this.tell({ appId });
  setOAuthToken = (token) => this.tell({ token });
  setDeveloperKey = (key) => this.tell({ key });
  setTitle = (title) => this.tell({ title });
  enableFeature = (feature) => this.tell({ feature });
  tell(told) {
    Object.assign(this.told, told);
    return this;
  }
  addView(view) {
    this.told.views.push(view.told.join(" "));
    return this;
  }
  setCallback(callback) {
    this.callback = callback;
    return this;
  }

  build() {
    const back = document.createElement("div");
    back.className = "picker-dialog-bg";
    back.style.cssText =
      "position: fixed; inset: 0; background: #fff; opacity: 0.75; z-index: 1000";
    const dialog = document.createElement("div");
    dialog.className = "picker-dialog";
    dialog.style.cssText =
      "position: fixed; left: 20%; top: 10%; width: 60%; height: 70%; z-index: 1001; background: #fff; border: 1px solid #888";
    const frame = document.createElement("iframe");
    frame.title = "Google Picker";
    frame.src = "https://docs.google.com/picker";
    frame.style.cssText = "width: 100%; height: 100%; border: 0";
    dialog.append(frame);
    const hear = ({ source, data }) => {
      if (source === frame.contentWindow) this.callback(data);
    };
    return {
      setVisible: async () => {
        const files = await window.playedPicker(this.told);
        window.addEventListener("message", hear);
        frame.onload = () => {
          frame.contentWindow.postMessage(files, "*");
          this.callback({ action: "loaded" });
        };
        document.body.append(back, dialog);
      },
      dispose() {
        window.removeEventListener("message", hear);
        back.remove();
        dialog.remove();
      },
    };
  }
}

window.gapi = {
  load(_library, { callback }) {
    window.google = {
      ...window.google,
      picker: {
        PickerBuilder,
        DocsView,
        DocsViewMode: { LIST: "list" },
        ViewId: { SPREADSHEETS: "spreadsheets", FORMS: "forms" },
        Feature: { SUPPORT_DRIVES: "drives" },
      },
    };
    callback();
  },
};
