(() => {
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Could not load " + src));
      document.head.appendChild(script);
    });
  }

  const PALETTES = {
    dark: {
      bg: "#0F0D21",
      pocketProtein: "#d3d4c2",
      protein: "#74b4a1",
      observed: "#cabdae",
      ca2: "#e88d63",
      kras: "#e88d63",
      good: "#66c7b5",
      miss: "#e88d63",
      frozen: "#66c7b5",
      tuned: "#e88d63",
      metal: "#9690EC",
      gdp: "#6e8fc2",
    },
    light: {
      bg: "#F4F2FC",
      pocketProtein: "#5c5973",
      protein: "#1c7b6a",
      observed: "#49465E",
      ca2: "#c9551d",
      kras: "#c9551d",
      good: "#0e7c6b",
      miss: "#c9551d",
      frozen: "#0e7c6b",
      tuned: "#c9551d",
      metal: "#6300F8",
      gdp: "#3b5998",
    },
  };

  function currentPalette() {
    return document.documentElement.dataset.theme === "light"
      ? PALETTES.light
      : PALETTES.dark;
  }

  window.__initializeCofoldingViewers = async function initializeViewers(article, baseDir) {
    const tasks = [];
    if (!window.$3Dmol) tasks.push(loadScript(baseDir + "3dmol.js"));
    if (!window.__COFOLDING_DATA__) tasks.push(loadScript(baseDir + "molecular-data.js?v=5b7775bd18ae"));
    await Promise.all(tasks);

    const data = window.__COFOLDING_DATA__;
    if (!data || !data.structures || !data.comparisons) {
      throw new Error("Could not load the molecular coordinates.");
    }
    const { structures, comparisons } = data;
    const syncGroups = new Map();
    const restylers = [];

    for (const viewport of article.querySelectorAll("[data-molecule]")) {
      const scene = viewport.dataset.molecule;
      const comparison = comparisons[scene];
      const isPocket = Boolean(comparison) || scene === "frozen" || scene === "tuned";
      try {
        const palette = currentPalette();
        const viewer = window.$3Dmol.createViewer(viewport, {
          backgroundColor: palette.bg,
          projection: "orthographic",
        });
        const protein = viewer.addModel(comparison?.protein ?? structures[isPocket ? "pocket" : scene], "pdb");
        if (protein.selectedAtoms({ atom: "CA", hetflag: false }).length < 100) {
          throw new Error("The protein coordinates could not be loaded.");
        }

        function modelFormat(coordinates) {
          return /^(?:ATOM|HETATM)\s/m.test(coordinates) ? "pdb" : "sdf";
        }

        function addLigand(coordinates) {
          const text = typeof coordinates === "string" ? coordinates : coordinates.pdb;
          const ligand = viewer.addModel(text, modelFormat(text));
          if (ligand.selectedAtoms({}).length < 10) {
            throw new Error("The ligand coordinates could not be loaded.");
          }
          return ligand;
        }

        let poses = null;
        let select = null;
        let singleLigand = null;
        const fixedPose = viewport.dataset.pose;
        const outcome = viewport.dataset.outcome;
        if (comparison && fixedPose) {
          singleLigand = addLigand(comparison.poses[fixedPose]);
        } else if (comparison) {
          select = viewport.closest("figure").querySelector("[data-pose-select]");
          poses = Object.entries(comparison.poses).map(([key, coordinates]) => [
            key,
            addLigand(coordinates),
          ]);
        } else {
          singleLigand = addLigand(structures[isPocket ? scene : scene + "Ligand"]);
        }

        let observed = null;
        if (isPocket) {
          const observedCoords = comparison?.observed ?? structures.observed;
          observed = viewer.addModel(observedCoords, modelFormat(observedCoords));
        }

        function applyStyles() {
          const p = currentPalette();
          viewer.setBackgroundColor(p.bg);
          protein.setStyle({ hetflag: false }, {
            cartoon: {
              color: isPocket ? p.pocketProtein : p.protein,
              opacity: isPocket ? 0.30 : 1,
            },
          });
          protein.setStyle({ resn: "ZN" }, { sphere: { color: p.metal, radius: 0.5 } });
          protein.setStyle({ resn: "MG" }, { sphere: { color: p.metal, radius: 0.5 } });
          protein.setStyle({ resn: "GDP" }, { stick: { color: p.gdp, radius: 0.16 } });

          if (poses) {
            for (const [key, ligand] of poses) {
              const color = key.startsWith("frozen") ? p.frozen : p.tuned;
              ligand.setStyle({}, { stick: { color, radius: 0.22 } });
              if (key === select.value) ligand.show();
              else ligand.hide();
            }
          } else if (singleLigand) {
            const color = outcome
              ? p[outcome]
              : fixedPose
                ? (fixedPose.startsWith("frozen") ? p.frozen : p.tuned)
                : p[scene];
            singleLigand.setStyle({}, { stick: { color, radius: isPocket ? 0.22 : 0.25 } });
          }

          if (observed) {
            observed.setStyle({}, { stick: { color: p.observed, radius: 0.13 } });
          }
          viewer.render();
        }

        if (select) {
          select.addEventListener("change", applyStyles);
        }

        applyStyles();
        if (observed) {
          viewer.zoomTo({ model: observed });
          viewer.zoom(comparison ? 0.62 : 0.74);
        } else {
          viewer.zoomTo();
          viewer.zoom(0.90);
        }
        viewer.render();
        restylers.push(applyStyles);

        const initialView = viewer.getView().slice();

        const syncGroup = viewport.dataset.syncGroup;
        if (syncGroup) {
          let group = syncGroups.get(syncGroup);
          if (!group) {
            group = [];
            syncGroups.set(syncGroup, group);
          }
          group.push(viewer);
        }

        viewport.addEventListener("keydown", event => {
          const directions = {
            ArrowLeft: ["y", -12, -16, 0],
            ArrowRight: ["y", 12, 16, 0],
            ArrowUp: ["x", -12, 0, -16],
            ArrowDown: ["x", 12, 0, 16],
          };
          const direction = directions[event.key];
          if (direction) {
            const [axis, angle, dx, dy] = direction;
            if (event.shiftKey) viewer.translateScene(dx, dy);
            else viewer.rotate(angle, axis);
          } else if (event.key === "+" || event.key === "=") {
            viewer.zoom(1.2);
          } else if (event.key === "-") {
            viewer.zoom(1 / 1.2);
          } else if (event.key === "Home") {
            viewer.setView(initialView);
          } else {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
        });
      } catch (error) {
        viewport.replaceChildren();
        viewport.classList.add("molecule-unavailable");
        viewport.textContent = "Interactive 3D requires a WebGL-enabled browser.";
        console.warn("Molecular viewer could not open.", error);
      }
    }

    for (const group of syncGroups.values()) {
      if (group.length < 2) continue;
      const masterView = group[0].getView();
      for (const viewer of group) {
        if (viewer !== group[0]) viewer.setView(masterView, true);
        for (const peer of group) {
          if (peer !== viewer) viewer.linkViewer(peer);
        }
      }
    }

    if (restylers.length && "MutationObserver" in window) {
      const themeObserver = new MutationObserver(() => {
        for (const fn of restylers) fn();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    }
  };
})();
