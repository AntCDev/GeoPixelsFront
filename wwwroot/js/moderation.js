const MOD_LAYERS = {
    0: { name: "Base canvas", eventId: null },
    1: { name: "Christmas", eventId: 1 },
};

let areaClearPoint1 = null;
let rollbackAreaPoint1 = null;

function populateClearLayerSelect() {
    const select = document.getElementById("clearLayerSelect");
    if (!select || select.options.length) return;
    for (const [id, layer] of Object.entries(MOD_LAYERS)) {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = `${id} - ${layer.name}`;
        select.appendChild(opt);
    }
}

function getSelectedClearLayer() {
    const id = parseInt(document.getElementById("clearLayerSelect").value, 10);
    return { id, ...MOD_LAYERS[id] };
}

function setClearResult(text, state) {
    const box = document.getElementById("clearResultBox");
    box.textContent = text;
    box.className = box.dataset.baseClass + (state ? " " + state : "");
}

function toggleClearAreaTool(show) {
    const modal = document.getElementById("clearAreaModal");
    const selectBtn = document.getElementById('initiateAreaSelectBtn');

    if (show) {
        populateClearLayerSelect();
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150);

        if (appState.toolMode === 'areaClearSelect') {
            setToolMode('none');
            selectBtn.innerText = "Select on Map (2 Clicks)";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
            areaClearPoint1 = null;
        }
    }
}

function initiateAreaSelect() {
    const selectBtn = document.getElementById('initiateAreaSelectBtn');

    if (appState.toolMode === 'areaClearSelect') {
        setToolMode('none');
        selectBtn.innerText = "Select on Map (2 Clicks)";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        areaClearPoint1 = null;
        showAlert("Selection Canceled", "Area selection has been canceled.");
    } else {
        setToolMode('areaClearSelect');
        areaClearPoint1 = null;
        document.getElementById('clearPoint1Input').value = "";
        document.getElementById('clearPoint2Input').value = "";
        selectBtn.innerText = "Cancel Selection";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Area", "Click the first corner on the map.");
        toggleClearAreaTool(true);
    }
}

function toggleEraseMode() {
    const isSpecificUser = document.getElementById("modeSpecificUser").checked;
    document.getElementById("targetUserContainer").style.display = isSpecificUser ? "block" : "none";
}

async function confirmClearArea() {
    const point1 = document.getElementById("clearPoint1Input").value.trim();
    const point2 = document.getElementById("clearPoint2Input").value.trim();
    const isSpecificUser = document.getElementById("modeSpecificUser").checked;
    const targetUserId = document.getElementById("targetUserIdInput").value.trim();
    const layer = getSelectedClearLayer();

    if (!point1 || !point2) {
        setClearResult("Error: Both corner coordinates are required.", "error");
        return;
    }
    if (!layer.name) {
        setClearResult("Error: Select a valid layer.", "error");
        return;
    }

    let confirmationMessage;
    if (isSpecificUser) {
        if (!targetUserId) {
            setClearResult("Error: A Target User ID is required.", "error");
            return;
        }
        confirmationMessage = `[Layer ${layer.id}: ${layer.name}] Are you sure you want to PERMANENTLY delete all pixels belonging to User ID ${targetUserId} between ${point1} and ${point2}?`;
    } else {
        confirmationMessage = `DANGER [Layer ${layer.id}: ${layer.name}]: Are you sure you want to delete ALL pixels between ${point1} and ${point2} regardless of user? This cannot be undone.`;
    }

    const confirmation = await showQuestion(confirmationMessage, "Yes, Execute Erase", "Cancel");
    if (confirmation) {
        await executeClearArea(point1, point2, isSpecificUser, targetUserId, layer.id);
    }
}

async function executeClearArea(point1, point2, isSpecificUser, targetUserId, layerId) {
    setClearResult("Processing...", "result-processing");

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        setClearResult("Error: You must be logged in as a moderator to use this tool.", "error");
        return;
    }

    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("point1", point1);
    formData.append("point2", point2);
    formData.append("layer", layerId);
    if (isSpecificUser) {
        formData.append("targetUserId", targetUserId);
    }

    const targetEndpoint = isSpecificUser ? "/ClearPixelAreaByUser" : "/ClearPixelArea";

    try {
        const response = await fetch(url + targetEndpoint, { method: "POST", body: formData });
        const responseText = await response.text();

        if (!response.ok) {
            setClearResult(`Error ${response.status}: ${responseText}`, "error");
        } else {
            const data = JSON.parse(responseText);
            setClearResult(JSON.stringify(data, null, 2), "success");
            showAlert("Success", `Erase executed on ${MOD_LAYERS[layerId].name}. Map will refresh.`);
        }
    } catch (err) {
        setClearResult("Request failed: " + err.message, "error");
    }
}

makeDraggable(document.getElementById("clearAreaModal"));

function populateGlobalRollbackLayerSelect() {
    const select = document.getElementById("globalRollbackLayerSelect");
    if (!select || select.options.length) return;
    for (const [id, layer] of Object.entries(MOD_LAYERS)) {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = `${id} - ${layer.name}`;
        select.appendChild(opt);
    }
    updateGlobalRollbackLayerHints();
}

function getSelectedGlobalRollbackLayer() {
    const id = parseInt(document.getElementById("globalRollbackLayerSelect").value, 10);
    return { id, ...MOD_LAYERS[id] };
}

function updateGlobalRollbackLayerHints() {
    const layer = getSelectedGlobalRollbackLayer();
    const isEvent = layer.eventId != null;
    document.getElementById("globalRollbackNoHistoryHint").textContent = isEvent
        ? "Pixels with no earlier owner are erased (the event layer starts empty)."
        : "Pixels with no earlier owner are cleared and attributed to you.";
}

function setGlobalRollbackResult(text, state) {
    const box = document.getElementById("globalRollbackResultBox");
    box.textContent = text;
    box.className = box.dataset.baseClass + (state ? " " + state : "");
}

function toggleGlobalRollbackTool(show) {
    const modal = document.getElementById("globalRollbackModal");

    if (show) {
        populateGlobalRollbackLayerSelect();
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150);
    }
}

async function confirmGlobalRollback() {
    const targetUserId = document.getElementById("globalRollbackTargetUserIdInput").value.trim();
    const confirmUserId = document.getElementById("globalRollbackConfirmUserIdInput").value.trim();
    const attributeEl = document.getElementById("globalRollbackAttributionCheckbox");
    const layer = getSelectedGlobalRollbackLayer();

    setGlobalRollbackResult("Waiting for action...", "");

    if (!targetUserId || !Number.isInteger(Number(targetUserId)) || Number(targetUserId) <= 0) {
        setGlobalRollbackResult("Error: A valid Target User ID is required.", "error");
        return;
    }
    if (confirmUserId !== targetUserId) {
        setGlobalRollbackResult("Error: The confirmation ID does not match the Target User ID.", "error");
        return;
    }
    if (!layer.name) {
        setGlobalRollbackResult("Error: Select a valid layer.", "error");
        return;
    }

    const confirmation = await showQuestion(
        `ARE YOU ABSOLUTELY SURE?\n\nLayer ${layer.id}: ${layer.name}\n\nYou are about to GLOBALLY roll back every pixel User ID ${targetUserId} owns on this layer, across the entire canvas.\n\nTHIS CANNOT BE UNDONE.`,
        "Yes, Global Rollback",
        "Cancel"
    );

    if (confirmation) {
        await executeRollbackAllPixelsByUser(
            targetUserId,
            layer.id,
            attributeEl ? attributeEl.checked : true
        );
    }
}

async function executeRollbackAllPixelsByUser(targetUserId, layerId, attributeToModerator = true) {
    const submitBtn = document.getElementById("globalRollbackSubmitBtn");
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        setGlobalRollbackResult("Error: You must be logged in as a moderator to use this tool.", "error");
        return;
    }

    setGlobalRollbackResult("Queueing global rollback...", "result-processing");
    if (submitBtn) submitBtn.disabled = true;

    const payload = {
        token: token,
        moderatorId: parseInt(moderatorId, 10),
        targetUserId: parseInt(targetUserId, 10),
        layer: layerId,
        attributeToModerator: attributeToModerator
    };

    try {
        const response = await fetch(url + "/RollbackAllPixelsByUser", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        const responseText = await response.text();

        if (!response.ok) {
            setGlobalRollbackResult(`Error ${response.status}: ${responseText}`, "error");
            return;
        }

        const data = JSON.parse(responseText);
        setGlobalRollbackResult(JSON.stringify(data, null, 2), "success");
        document.getElementById("globalRollbackConfirmUserIdInput").value = "";

        showAlert(
            "Rollback Queued",
            `Global rollback of user ${targetUserId} on ${MOD_LAYERS[layerId].name} is running in the background.\nThe result will be posted to the mod webhook when it finishes.`
        );
    } catch (err) {
        setGlobalRollbackResult("Request failed: " + err.message, "error");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}
makeDraggable(document.getElementById("globalRollbackModal"));

async function executeClearAllPixelsByUser(targetUserId) {
    // 1. --- CONFIRMATION PROMPT ---
    if (!confirm(`Are you absolutely sure you want to clear ALL pixels for user ${targetUserId}? This action cannot be undone.`)) {
        console.log("Global wipe cancelled by moderator.");
        return; // Exit the function if they click 'Cancel'
    }

    // Try to find the result box, otherwise fallback to console logging
    const resultBox = document.getElementById("clearResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Global Wipe...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Global Wipe...");
    }

    const token = tokenUser;
    const moderatorId = userID;

    // 2. --- VALIDATION ---
    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!targetUserId) {
        const msg = "Error: You must provide a targetUserId.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // 3. --- FORM DATA (No Coordinates) ---
    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("targetUserId", targetUserId);

    // 4. --- EXECUTE REQUEST ---
    try {
        // Updated to the new endpoint
        const response = await fetch(url + "/ClearAllPixelsByUser", {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            if (typeof showAlert === "function") {
                showAlert("Success", `All pixels for user ${targetUserId} cleared. Map will refresh.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
async function executeClearAreaByUser(point1, point2, targetUserId) {
    // Try to find the result box, otherwise fallback to console logging
    const resultBox = document.getElementById("clearResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Target Wipe...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Target Wipe...");
    }

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!targetUserId) {
        const msg = "Error: You must provide a targetUserId.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("point1", point1);
    formData.append("point2", point2);
    formData.append("targetUserId", targetUserId);

    try {
        const response = await fetch(url + "/ClearPixelAreaByUser", {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            if (typeof showAlert === "function") {
                showAlert("Success", `Pixels for user ${targetUserId} cleared. Map will refresh.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
async function executeTransferOwnership(point1, point2, targetUserId, recipientUserId) {
    const resultBox = document.getElementById("clearResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Ownership Transfer...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Ownership Transfer...");
    }

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!targetUserId || !recipientUserId) {
        const msg = "Error: You must provide both a targetUserId and a recipientUserId.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("point1", point1);
    formData.append("point2", point2);
    formData.append("targetUserId", targetUserId);
    formData.append("recipientUserId", recipientUserId);

    try {
        const response = await fetch(url + "/TransferPixelOwnership", {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            if (typeof showAlert === "function") {
                showAlert("Success", `Ownership transferred from ${targetUserId} to ${recipientUserId}.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}

async function executeOverturnBan(bannedUserId, moderatorComment) {
    // Try to find the result box, otherwise fallback to console logging
    const resultBox = document.getElementById("overturnResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Ban Overturn...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Ban Overturn...");
    }

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!bannedUserId) {
        const msg = "Error: You must provide a bannedUserId.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!moderatorComment) {
        const msg = "Error: You must provide a moderator comment.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (moderatorComment.length > 2000) {
        const msg = "Error: Comment cannot exceed 2000 characters.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // The backend expects a JSON payload, so we build an object matching the C# TryGetProperty keys
    const requestBody = {
        ModeratorId: parseInt(moderatorId, 10),
        Token: token,
        BannedUserId: parseInt(bannedUserId, 10),
        ModeratorComment: moderatorComment
    };

    try {
        const response = await fetch(url + "/OverturnBan", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(requestBody)
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            if (typeof showAlert === "function") {
                showAlert("Success", `Ban successfully overturned for user ${bannedUserId}.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
async function executeClearAreaByColors(point1, point2, targetColors) {
    // Try to find the result box, otherwise fallback to console logging
    const resultBox = document.getElementById("clearResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Color Wipe...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Color Wipe...");
    }

    const token = tokenUser; // Assumes these are in global scope like the original function
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // Ensure targetColors is passed and is a non-empty array
    if (!targetColors || !Array.isArray(targetColors) || targetColors.length === 0) {
        const msg = "Error: You must provide a valid array of target colors.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("point1", point1);
    formData.append("point2", point2);
    // Convert the array [1,2,3] into the string "1,2,3" expected by the backend
    formData.append("colors", targetColors.join(','));

    try {
        const response = await fetch(url + "/ClearPixelAreaByColors", {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            if (typeof showAlert === "function") {
                showAlert("Success", `Targeted colors successfully cleared. Map will refresh.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
async function DemoteJanitor(targetID, message) {
    // 1. Prompt the moderator to confirm the action
    const isConfirmed = confirm(`Are you absolutely sure you want to demote Janitor ID ${targetID} and blacklist them from reapplying?\n\nReason: "${message}"`);
    if (!isConfirmed) {
        console.log("Demotion cancelled.");
        return;
    }

    // Try to find a result box, otherwise fallback to console logging
    const resultBox = document.getElementById("actionResultBox");

    if (resultBox) {
        resultBox.textContent = "Processing Demotion...";
        resultBox.className = "result-processing";
    } else {
        console.log("Processing Demotion...");
    }

    // Assumes these are in global scope
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // Validate inputs
    if (!targetID || !message || message.trim() === "") {
        const msg = "Error: You must provide a valid Target ID and a message/reason.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // Create the JSON payload expected by the C# backend
    const payload = {
        UserID: parseInt(moderatorId),
        token: token,
        TargetID: parseInt(targetID),
        Message: message.trim()
    };

    try {
        // Send as application/json since the backend parses JsonDocument from the raw body
        const response = await fetch(url + "/DemoteJanitor", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            // Trigger an in-game/on-site alert if the function exists
            if (typeof showAlert === "function") {
                showAlert("Success", `User ${targetID} has been successfully demoted.`);
            }
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
function toggleRestoreAreaTool(show) {
    const modal = document.getElementById("restoreAreaModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration
    }
}
async function confirmRestoreArea() {
    const targetUserId = document.getElementById("restoreTargetUserIdInput").value;
    const resultBox = document.getElementById("restoreResultBox");
    resultBox.className = ""; // Reset result box style

    // --- Validation ---
    if (!targetUserId) {
        resultBox.textContent = "Error: Target User ID is required.";
        resultBox.className = "error";
        return;
    }
    if (!ghostImageFileObject) {
        resultBox.textContent = "Error: No ghost image (template) is loaded. Please upload one via the Ghost Image Settings.";
        resultBox.className = "error";
        return;
    }
    if (!ghostImageTopLeft) {
        resultBox.textContent = "Error: Ghost image has not been placed. Please place it on the map first.";
        resultBox.className = "error";
        return;
    }
    // --- End Validation ---

    // Calculate coordinates from grid
    const topLeftX = ghostImageTopLeft.gridX;
    const topLeftY = ghostImageTopLeft.gridY;

    // Use the provided showQuestion function
    const confirmation = await showQuestion(
        `Are you sure you want to restore this area?\n\nThis will use your loaded template (${ghostImageFileObject.name}) and place it at (${topLeftX}, ${topLeftY}). It will replace all pixels in that area belonging to User ID ${targetUserId}.\n\nTHIS CANNOT BE UNDONE.`,
        "Yes, Restore Area",
        "Cancel"
    );

    if (confirmation) {
        // If user confirmed, proceed with the deletion
        await executeRestoreArea(targetUserId, topLeftX, topLeftY, ghostImageFileObject);
    }
}

async function executeRestoreArea(targetUserId, topLeftX, topLeftY, imageFile) {
    const resultBox = document.getElementById("restoreResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    // Use global variables
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("targetUserId", targetUserId);
    formData.append("topLeftX", topLeftX);
    formData.append("topLeftY", topLeftY);
    formData.append("imageFile", imageFile);

    try {
        const response = await fetch(url + "/RestoreAreaFromImage", {
            method: "POST",
            body: formData
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            const data = JSON.parse(responseText);
            resultBox.textContent = JSON.stringify(data, null, 2);
            resultBox.className = "success";
            showAlert("Success", "Area has been restored. Map will refresh.");
            // You should trigger a map refresh here
            // e.g., forceFullRedraw();
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}

makeDraggable(document.getElementById("restoreAreaModal"));


function toggleGrantEnergyTool(show) {
    const modal = document.getElementById("grantEnergyModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration

        // Also, cancel the selection mode if it's active
        if (appState.toolMode === 'grantEnergySelect') {
            setToolMode('none');
            const selectBtn = document.getElementById('initiateGrantCoordSelectBtn');
            selectBtn.innerText = "Get from Map";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        }
    }
}
function initiateGrantEnergyCoordSelect() {
    const selectBtn = document.getElementById('initiateGrantCoordSelectBtn');

    if (appState.toolMode === 'grantEnergySelect') {
        // --- Cancel Selection ---
        setToolMode('none');
        selectBtn.innerText = "Get from Map";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
    } else {
        // --- Start Selection ---
        setToolMode('grantEnergySelect');
        selectBtn.innerText = "Cancel";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Coordinate", "Click anywhere on the map.");
        toggleGrantEnergyTool(true); // Ensure modal is open
    }
}
async function confirmGrantEnergy() {
    const resultBox = document.getElementById("grantEnergyResultBox");
    const amount = parseInt(document.getElementById("grantAmountInput").value, 10);
    const coordinates = document.getElementById("grantCoordsInput").value;
    const reason = document.getElementById("grantReasonInput").value;

    // --- Client-side validation ---
    if (!amount || !coordinates || !reason) {
        resultBox.textContent = "Error: All fields (Amount, Coordinates, Reason) are required.";
        resultBox.className = "error";
        return;
    }
    if (amount <= 0 || amount > 5000) {
        resultBox.textContent = "Error: Amount must be between 1 and 5000.";
        resultBox.className = "error";
        return;
    }
    if (!coordinates.match(/^-?\d+,-?\d+$/)) {
        resultBox.textContent = "Error: Coordinates must be in 'x,y' format (e.g., -123,456).";
        resultBox.className = "error";
        return;
    }
    if (reason.trim() === "") {
        resultBox.textContent = "Error: Reason cannot be empty.";
        resultBox.className = "error";
        return;
    }
    // --- End validation ---

    // Use the provided showQuestion function
    const confirmation = await showQuestion(
        `Are you sure you want to grant yourself ${amount} energy?\n\nReason: ${reason}\nCoordinates: ${coordinates}\n\nThis action will be logged.`,
        "Yes, Grant Energy",
        "Cancel"
    );

    if (confirmation) {
        await executeGrantEnergy(amount, coordinates, reason.trim());
    }
}
async function executeGrantEnergy(amount, coordinates, reason) {
    const resultBox = document.getElementById("grantEnergyResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    // Use global variables
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    // --- IMPORTANT: This endpoint expects a raw JSON body ---
    const bodyObject = {
        moderatorId: moderatorId,
        token: token,
        amount: amount,
        coordinates: coordinates,
        reason: reason
    };

    try {
        // Assume the endpoint URL from the function name
        const response = await fetch(url + "/GrantModeratorEnergy", {
            method: "POST",
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(bodyObject) // Send as a JSON string
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            // Try to parse as JSON, fall back to text
            try {
                const data = JSON.parse(responseText);
                resultBox.textContent = JSON.stringify(data, null, 2);
            } catch (e) {
                resultBox.textContent = responseText;
            }
            resultBox.className = "success";
            showAlert("Success", "Energy has been granted.");
            // You might want to update the user's energy display here
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}
makeDraggable(document.getElementById("grantEnergyModal"));



function toggleBanTool(show) {
    const modal = document.getElementById("banUserModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration
    }
}
function getInspectedUserForBan() {
    //targetId
    // 'pixelUser' is from your provided map.on('click') 'inspect' mode logic
    if (targetId) {
        document.getElementById("banUserIdInput").value = targetId;
        showAlert("User ID Set", `User ID ${targetId} loaded from inspected pixel.`);
    } else {
        showAlert("No User Inspected", "Please inspect a pixel placed by a user first.");
    }
}
async function confirmBanUser() {
    const resultBox = document.getElementById("banResultBox");
    const reportedUserId = parseInt(document.getElementById("banUserIdInput").value, 10);
    const motive = document.getElementById("banMotiveSelect").value;
    const comment = document.getElementById("banCommentTextarea").value;

    // --- Client-side validation ---
    if (!reportedUserId || reportedUserId <= 0) {
        resultBox.textContent = "Error: A valid User ID to Ban is required.";
        resultBox.className = "error";
        return;
    }
    // --- End validation ---

    // Use the provided showQuestion function
    const confirmation = await showQuestion(
        `Are you absolutely sure you want to PERMANENTLY BAN User ID ${reportedUserId} for "${motive}"?\n\.`,
        "Yes, Ban User",
        "Cancel"
    );

    if (confirmation) {
        await executeBanUser(reportedUserId, motive, comment);
    }
}
async function executeBanUser(reportedUserId, motive, comment) {
    const resultBox = document.getElementById("banResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    // Use global variables
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    // --- This endpoint expects a raw JSON body ---
    const payload = {
        ModeratorId: moderatorId,
        Token: token,
        ReportedUserId: reportedUserId,
        Motive: motive,
        Comment: comment || "" // Send empty string if no comment
    };

    try {
        const response = await fetch(url + "/InstantBanUser", {
            method: "POST",
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload) // Send as a JSON string
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            try {
                const data = JSON.parse(responseText);
                resultBox.textContent = JSON.stringify(data, null, 2);
            } catch (e) {
                resultBox.textContent = responseText;
            }
            resultBox.className = "success";
            showAlert("Success", `User ${reportedUserId} has been permanently banned.`);
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}
makeDraggable(document.getElementById("banUserModal"));

function toggleRestrictReportTool(show) {
    const modal = document.getElementById("restrictReportModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration
    }
}
async function confirmRestrictReport() {
    const resultBox = document.getElementById("restrictReportResultBox");
    const targetUserId = parseInt(document.getElementById("restrictTargetIdInput").value, 10);
    const reason = document.getElementById("restrictReasonInput").value;

    // --- Client-side validation ---
    if (!targetUserId || !reason) {
        resultBox.textContent = "Error: All fields (Target User ID, Reason) are required.";
        resultBox.className = "error"; // Ensure you have a CSS class for "error"
        return;
    }
    if (targetUserId <= 0) {
        resultBox.textContent = "Error: Target User ID must be a positive number.";
        resultBox.className = "error";
        return;
    }
    if (reason.trim() === "") {
        resultBox.textContent = "Error: Reason cannot be empty.";
        resultBox.className = "error";
        return;
    }
    // --- End validation ---

    // Use the provided showQuestion function
    const confirmation = await showQuestion(
        `Are you sure you want to restrict User ID ${targetUserId} from reporting?\n\nReason: ${reason}\n\nThis action will be logged.`,
        "Yes, Restrict User",
        "Cancel"
    );

    if (confirmation) {
        await executeRestrictReport(targetUserId, reason.trim());
    }
}
async function executeRestrictReport(targetUserId, reason) {
    const resultBox = document.getElementById("restrictReportResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing"; // Ensure you have this CSS class

    // Use global variables for moderator credentials
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    // This is the JSON body your C# endpoint expects
    const bodyObject = {
        moderatorId: moderatorId,
        token: token,
        targetUserId: targetUserId,
        reason: reason
    };

    try {
        // Assumes 'url' is a global variable pointing to your API base
        const response = await fetch(url + "/SetUserCantReport", {
            method: "POST",
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(bodyObject) // Send as a JSON string
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            // Try to parse as JSON, fall back to text
            try {
                const data = JSON.parse(responseText);
                resultBox.textContent = JSON.stringify(data, null, 2);
            } catch (e) {
                resultBox.textContent = responseText;
            }
            resultBox.className = "success"; // Ensure you have a "success" CSS class
            showAlert("Success", "User has been restricted from reporting.");
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}
makeDraggable(document.getElementById("restrictReportModal"));

function toggleWarnTool(show) {
    const modal = document.getElementById("warnUserModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration
    }
}
function getInspectedUserForWarn() {
    // 'targetId' should be a global or accessible variable set by your 'inspectPixel' function
    if (targetId) {
        document.getElementById("warnUserIdInput").value = targetId;
        showAlert("User ID Set", `User ID ${targetId} loaded from inspected pixel.`);
    } else {
        showAlert("No User Inspected", "Please inspect a pixel placed by a user first.");
    }
}
async function confirmWarnUser() {
    const resultBox = document.getElementById("warnResultBox");
    const targetUserId = parseInt(document.getElementById("warnUserIdInput").value, 10);
    const title = document.getElementById("warnTitleInput").value;
    const message = document.getElementById("warnMessageTextarea").value;

    // --- Client-side validation ---
    if (!targetUserId || targetUserId <= 0) {
        resultBox.textContent = "Error: A valid User ID to Warn is required.";
        resultBox.className = "error";
        return;
    }
    if (!title || title.trim() === "") {
        resultBox.textContent = "Error: A Title is required.";
        resultBox.className = "error";
        return;
    }
    if (!message || message.trim() === "") {
        resultBox.textContent = "Error: A Message is required.";
        resultBox.className = "error";
        return;
    }
    // --- End validation ---

    // Use your existing global showQuestion function
    const confirmation = await showQuestion(
        `Are you sure you want to send this warning to User ID ${targetUserId}?\n\nTitle: ${title}`,
        "Yes, Send Warning",
        "Cancel"
    );

    if (confirmation) {
        await executeWarnUser(targetUserId, title, message);
    }
}
async function executeWarnUser(targetUserId, title, message) {
    const resultBox = document.getElementById("warnResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    // Use global variables for auth (assuming 'tokenUser' and 'userID' are correct)
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    // --- Payload must match C# endpoint (camelCase) ---
    const payload = {
        moderatorId: moderatorId,
        token: token,
        targetUserId: targetUserId,
        title: title,
        message: message
    };

    try {
        // 'url' is your global API base URL
        const response = await fetch(url + "/WarnUser", {
            method: "POST",
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload) // Send as a JSON string
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            try {
                // Try to parse JSON for pretty printing, fall back to text
                const data = JSON.parse(responseText);
                resultBox.textContent = JSON.stringify(data, null, 2);
            } catch (e) {
                resultBox.textContent = responseText;
            }
            resultBox.className = "success";
            showAlert("Success", `Warning sent to user ${targetUserId}.`);
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}
makeDraggable(document.getElementById("warnUserModal"));



function populateRollbackLayerSelect() {
    const select = document.getElementById("rollbackLayerSelect");
    if (!select || select.options.length) return;
    for (const [id, layer] of Object.entries(MOD_LAYERS)) {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = `${id} - ${layer.name}`;
        select.appendChild(opt);
    }
    updateRollbackLayerHints();
}

function getSelectedRollbackLayer() {
    const id = parseInt(document.getElementById("rollbackLayerSelect").value, 10);
    return { id, ...MOD_LAYERS[id] };
}

// The two layers behave a little differently; tell the mod which rules apply.
function updateRollbackLayerHints() {
    const layer = getSelectedRollbackLayer();
    const isEvent = layer.eventId != null;
    document.getElementById("rollbackNoHistoryHint").textContent = isEvent
        ? "Pixels with no prior history are erased (the event layer starts empty)."
        : "Pixels with no prior history will be skipped.";
    document.getElementById("rollbackRefundHint").textContent = isEvent
        ? `If checked, the user's ${layer.name} event energy is credited directly, based on the server multiplier.`
        : "If checked, the user will be granted an energy refund based on the server multiplier.";
}

function setRollbackResult(text, state) {
    const box = document.getElementById("rollbackResultBox");
    box.textContent = text;
    box.className = box.dataset.baseClass + (state ? " " + state : "");
}

function toggleRollbackAreaTool(show) {
    const modal = document.getElementById("rollbackAreaModal");
    const selectBtn = document.getElementById('initiateRollbackAreaSelectBtn');

    if (show) {
        populateRollbackLayerSelect();
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150);

        if (appState.toolMode === 'areaRollbackSelect') {
            setToolMode('none');
            selectBtn.innerText = "Select on Map (2 Clicks)";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
            rollbackAreaPoint1 = null;
        }
    }
}

function initiateRollbackAreaSelect() {
    const selectBtn = document.getElementById('initiateRollbackAreaSelectBtn');

    if (appState.toolMode === 'areaRollbackSelect') {
        setToolMode('none');
        selectBtn.innerText = "Select on Map (2 Clicks)";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        rollbackAreaPoint1 = null;
        showAlert("Selection Canceled", "Area selection has been canceled.");
    } else {
        setToolMode('areaRollbackSelect');
        rollbackAreaPoint1 = null;
        document.getElementById('rollbackPoint1Input').value = "";
        document.getElementById('rollbackPoint2Input').value = "";
        selectBtn.innerText = "Cancel Selection";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Area", "Click the first corner on the map.");
        toggleRollbackAreaTool(true);
    }
}

function parsePoint(str) {
    const parts = str.split(',').map(s => s.trim());
    if (parts.length !== 2) return null;
    const [x, y] = parts.map(Number);
    return Number.isInteger(x) && Number.isInteger(y) ? [x, y] : null;
}

async function confirmRollbackArea() {
    const targetUserId = document.getElementById("rollbackTargetUserIdInput").value.trim();
    const point1 = document.getElementById("rollbackPoint1Input").value.trim();
    const point2 = document.getElementById("rollbackPoint2Input").value.trim();
    const layer = getSelectedRollbackLayer();

    setRollbackResult("Waiting for action...", "");

    if (!targetUserId) {
        setRollbackResult("Error: Target User ID is required.", "error");
        return;
    }
    if (!point1 || !point2) {
        setRollbackResult("Error: Both corner coordinates are required. Please select an area on the map.", "error");
        return;
    }
    if (!parsePoint(point1) || !parsePoint(point2)) {
        setRollbackResult("Error: Invalid coordinate format. Expected X,Y.", "error");
        return;
    }
    if (!layer.name) {
        setRollbackResult("Error: Select a valid layer.", "error");
        return;
    }

    const confirmation = await showQuestion(
        `ARE YOU SURE?\n\nLayer ${layer.id}: ${layer.name}\n\nYou are about to roll back all pixels for User ID ${targetUserId} in the area from ${point1} to ${point2}.\n\nThis will revert their pixels to the previous state. THIS CANNOT BE UNDONE.`,
        "Yes, Rollback User",
        "Cancel"
    );

    if (confirmation) {
        await executeRollbackArea(targetUserId, point1, point2, layer.id);
    }
}

async function executeRollbackArea(targetUserId, point1, point2, layerId) {
    setRollbackResult("Processing...", "result-processing");

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        setRollbackResult("Error: You must be logged in as a moderator to use this tool.", "error");
        return;
    }

    const p1 = parsePoint(point1);
    const p2 = parsePoint(point2);
    if (!p1 || !p2) {
        setRollbackResult("Error: Invalid coordinate format.", "error");
        return;
    }

    const attributeEl = document.getElementById("rollbackAttributionCheckbox");
    const refundEl = document.getElementById("rollbackReturnEnergyCheckbox");

    const bodyPayload = {
        token: token,
        moderatorId: parseInt(moderatorId, 10),
        targetUserId: parseInt(targetUserId, 10),
        x1: p1[0], y1: p1[1],
        x2: p2[0], y2: p2[1],
        layer: layerId,
        attributeToModerator: attributeEl ? attributeEl.checked : true,
        returnEnergy: refundEl ? refundEl.checked : false
    };

    try {
        const response = await fetch(url + "/RollbackUserInArea", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(bodyPayload)
        });

        const responseText = await response.text();

        if (!response.ok) {
            setRollbackResult(`Error ${response.status}: ${responseText}`, "error");
        } else {
            const data = JSON.parse(responseText);
            setRollbackResult(JSON.stringify(data, null, 2), "success");

            let alertMsg = `User's pixels on ${MOD_LAYERS[layerId].name} have been rolled back. Map will refresh.`;
            if (data.EnergyRefunded > 0) {
                alertMsg += `\nGranted ${data.EnergyRefunded} energy refund to the user.`;
            }
            showAlert("Success", alertMsg);
        }
    } catch (err) {
        setRollbackResult("Request failed: " + err.message, "error");
    }
}
makeDraggable(document.getElementById("rollbackAreaModal"));

let currentViewingAppealId = null;
let currentAppealData = null;
let appeals = []; // To store the fetched appeal list
let currentAppealsStartAt = 0;
const APPEALS_PER_PAGE = 50;
async function GetAppeals(token, userId, startAt = 0) {
    try {
        const ToSend = JSON.stringify({
            Token: token,
            UserId: userId,
            StartAt: startAt
        });

        const res = await fetch(url + "/GetAppealsList", { // <-- Uses Appeal endpoint
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: ToSend
        });

        if (!res.ok) {
            const errorText = await res.text();
            showAlert("Error " + res.status, errorText);
            return null;
        }

        const data = await res.json();
        return data.Appeals; // Returns the array of appeals
    } catch (err) {
        showAlert("Failed to fetch appeals: " + err.message, "Network Error");
        return null;
    }
}
async function GetAppealDetails(token, userId, appealId) {
    try {
        const ToSend = JSON.stringify({
            Token: token,
            UserId: userId,
            AppealId: appealId // Send AppealId as required by the endpoint
        });

        const res = await fetch(url + "/GetAppealDetails", { // <-- Uses Appeal Detail endpoint
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: ToSend
        });

        if (!res.ok) {
            const errorText = await res.text();
            showAlert("Error " + res.status, errorText);
            return null;
        }

        return await res.json(); // Returns the full appeal object
    } catch (err) {
        showAlert("Failed to fetch appeal details: " + err.message, "Network Error");
        return null;
    }
} async function RetrieveAppealEvidence(token, userId, appealId, fileName) {
    try {
        const ToSend = JSON.stringify({
            Token: token,
            UserId: userId,
            AppealId: appealId,
            FileName: fileName
        });

        // *** ASSUMPTION: You have an endpoint like this ***
        const res = await fetch(url + "/RetrieveAppealEvidence", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: ToSend
        });

        if (!res.ok) {
            console.error("Failed to retrieve appeal evidence:", res.status, await res.text());
            return null;
        }

        const blob = await res.blob();
        return URL.createObjectURL(blob);

    } catch (err) {
        console.error("Error retrieving appeal evidence:", err);
        return null;
    }
}
async function openAppealDetail(appealIndex) {
    // 1. Get the brief appeal details from our global list
    const briefAppeal = appeals[appealIndex];
    if (!briefAppeal) return;

    // 2. Fetch the full, detailed appeal
    const fullAppeal = await GetAppealDetails(tokenUser, userID, briefAppeal.AppealId);

    if (!fullAppeal) {
        showAlert("Could not load appeal", "Failed to retrieve details from the server.");
        return;
    }

    // 3. Store the full appeal data globally for SettleAppeal
    currentAppealData = fullAppeal;

    // 4. Populate basic info
    document.getElementById("appealDetailId").textContent = fullAppeal.AppealId;
    document.getElementById("appealDetailAppealingId").textContent = fullAppeal.AppealingUserId;
    document.getElementById("appealDetailReportId").textContent = fullAppeal.ReportId || "N/A";

    // 5. Populate Status
    const statusEl = document.getElementById("appealDetailStatus");
    if (fullAppeal.AppealIsClosed) {
        statusEl.textContent = "Closed";
        statusEl.className = "text-lg font-bold text-red-600";
    } else {
        statusEl.textContent = "Open";
        statusEl.className = "text-lg font-bold text-green-600";
    }

    // 6. Populate appellant's explanation
    const explanationDisplay = document.getElementById("appealDetailExplanation");
    if (fullAppeal.Explanation && fullAppeal.Explanation.trim() !== "") {
        explanationDisplay.textContent = fullAppeal.Explanation;
        explanationDisplay.classList.remove('italic', 'text-gray-400');
    } else {
        explanationDisplay.textContent = "No explanation provided by the appellant.";
        explanationDisplay.classList.add('italic', 'text-gray-400');
    }

    // 7. Populate Evidence Images
    const carousel = document.getElementById("appealDetailEvidence");
    carousel.innerHTML = "";
    const evidenceFileNames = (fullAppeal.AppealEvidence || "").split(',').filter(f => f.trim() !== "");

    if (evidenceFileNames.length === 0) {
        carousel.innerHTML = `<div class="w-full h-full flex items-center justify-center text-gray-500">No evidence was provided.</div>`;
    } else {
        for (const [index, fileName] of evidenceFileNames.entries()) {
            const imgUrl = await RetrieveAppealEvidence(tokenUser, userID, fullAppeal.AppealId, fileName);
            if (imgUrl) {
                const img = document.createElement("img");
                img.src = imgUrl;
                img.alt = `Evidence ${index + 1}`;
                img.className = "h-full w-auto flex-none rounded-lg shadow-md object-contain max-w-none";
                carousel.appendChild(img);
            }
        }
    }

    // --- === 8. POPULATE ACTIONS (MODIFIED) === ---

    // --- 8a. Populate Header Action Button ---
    const headerActionsContainer = document.getElementById("appealDetailHeaderActions");
    headerActionsContainer.innerHTML = ""; // Clear previous

    if (currentAppealData.ReportId) {
        headerActionsContainer.innerHTML = `
            <button onclick="openReportDetailById(${currentAppealData.ReportId})"
                    class="bg-blue-500 text-white px-4 py-1.5 rounded-lg shadow-sm hover:bg-blue-600 transition cursor-pointer text-sm">
                Review Report
            </button>
        `;
    } else {
        headerActionsContainer.innerHTML = `
            <button class="bg-gray-400 text-white px-4 py-1.5 rounded-lg shadow-sm cursor-not-allowed text-sm font-semibold" disabled>
                No Report
            </button>
        `;
    }

    // --- 8b. Populate Bottom Actions (Reasoning & Decision) ---
    const bottomActionsContainer = document.getElementById("appealDetailActions");
    bottomActionsContainer.innerHTML = ""; // Clear previous

    if (currentAppealData.AppealIsClosed) {
        bottomActionsContainer.innerHTML = `
            <div class="text-center w-full">
                <p class="text-lg font-semibold text-red-600">Appeal Closed</p>
                <p class="text-sm text-gray-500">No further actions can be taken.</p>
            </div>
        `;
    } else {
        // NEW Layout: [Button] [Textarea] [Button]
        bottomActionsContainer.innerHTML = `
            <div class="w-full">
                <label for="appealModeratorComment" class="block text-center text-sm font-semibold text-gray-700 mb-2">Moderator Reasoning (Required):</label>
                <div class="flex items-stretch gap-3 portrait:flex-col">
                    <button class="flex-shrink-0 bg-green-500 text-white px-4 py-2 rounded-lg shadow hover:bg-green-600 transition cursor-pointer portrait:w-full order-2 portrait:order-1"
                            onclick="SettleAppeal('Yes')">
                        Accept Appeal
                    </button>
                    
                    <textarea id="appealModeratorComment" rows="2" 
                              class="flex-grow w-full p-2 border border-gray-300 rounded-lg shadow-sm focus:ring-blue-500 focus:border-blue-500 order-1 portrait:order-2" 
                              placeholder="Reason for accepting/rejecting..."></textarea>
                    
                    <button class="flex-shrink-0 bg-red-500 text-white px-4 py-2 rounded-lg shadow hover:bg-red-600 transition cursor-pointer portrait:w-full order-3"
                            onclick="SettleAppeal('No')">
                        Reject Appeal
                    </button>
                </div>
            </div>
        `;
    }

    // 9. Hide list modal and show detail modal (was step 8)
    document.getElementById('appealListModal').classList.add('hidden');
    document.getElementById('appealDetailModal').classList.remove('hidden');
}
async function openAppealList(startAt = 0) {
    // 1. Update global pagination state
    currentAppealsStartAt = startAt;

    // 2. Fetch the list of appeals
    const appealList = await GetAppeals(tokenUser, userID, startAt);
    if (!appealList) return; // Exit if fetching failed

    // 3. Store the fetched appeals globally
    appeals = appealList;

    // 4. Get the container for the list
    const listContainer = document.getElementById("appealListContainer");
    listContainer.innerHTML = ""; // Clear previous list

    // 5. Check if any appeals were returned
    if (appeals.length === 0 && startAt === 0) {
        listContainer.innerHTML = `<p class="text-center text-gray-500 p-4">No appeals found.</p>`;
    } else {
        // 6. Populate the list
        appeals.forEach((appeal, index) => {
            const appealElement = document.createElement("div");
            // === MODIFIED: Set to 7 columns on desktop ===
            appealElement.className = "grid grid-cols-3 md:grid-cols-7 gap-4 p-4 border-b border-gray-200 last:border-b-0 items-center md:hover:bg-gray-50";

            // --- Status Logic ---
            let statusText = appeal.IsClosed ? "Closed" : "Open";
            let statusColor = appeal.IsClosed ? "text-red-600" : "text-green-600";
            const status = `<span class="font-bold ${statusColor}">${statusText}</span>`;

            // --- NEW: Outcome Logic ---
            let outcomeText = "N/A";
            let outcomeColor = "text-gray-500";
            if (appeal.IsClosed) {
                if (appeal.IsAccepted === true) {
                    outcomeText = "Accepted";
                    outcomeColor = "text-green-700";
                } else if (appeal.IsAccepted === false) {
                    outcomeText = "Denied";
                    outcomeColor = "text-red-700";
                }
                // If IsAccepted is null (e.g., old data), it remains "N/A"
            }
            const outcome = `<span class="font-semibold ${outcomeColor}">${outcomeText}</span>`;

            // --- NEW: Moderator Logic ---
            const moderator = appeal.SettledByModeratorId !== null
                ? appeal.SettledByModeratorId
                : 'N/A';

            // === MODIFIED: List Item HTML (Added new fields for mobile and desktop) ===
            appealElement.innerHTML = `
                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-1">Appeal ID</div>
                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-2">Appealing User</div>
                <div class="font-mono text-gray-900 col-span-1 md:col-span-1">${appeal.AppealId}</div>
                <div class="font-mono text-gray-700 col-span-2 md:col-span-1">${appeal.AppealingUserId}</div>

                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-1">Report ID</div>
                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-2">Status</div>
                <div class="font-mono text-gray-700 col-span-1 md:col-span-1">${appeal.ReportId || 'N/A'}</div>
                <div class="col-span-2 md:col-span-1">${status}</div>

                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-1">Outcome</div>
                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-2">Moderator</div>
                <div class="col-span-1 md:col-span-1">${outcome}</div>
                <div class="font-mono text-gray-700 col-span-2 md:col-span-1">${moderator}</div>

                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase col-span-3">Action</div>
                <div class="col-span-3 md:col-span-1 text-right">
                    <button onclick="openAppealDetail(${index})"
                            class="bg-blue-600 text-white px-4 py-1.5 rounded-lg shadow-sm hover:bg-blue-700 transition cursor-pointer text-sm font-semibold w-full md:w-auto">
                        Review
                    </button>
                </div>
            `;
            listContainer.appendChild(appealElement);
        });
    }

    // 7. Update Pagination Controls
    updateAppealsPagination(appeals.length);

    // 8. Show the appeal list modal
    document.getElementById('appealListModal').classList.remove('hidden');
}
function nextAppealsPage() {
    currentAppealsStartAt += APPEALS_PER_PAGE;
    openAppealList(currentAppealsStartAt);
}
function prevAppealsPage() {
    currentAppealsStartAt = Math.max(0, currentAppealsStartAt - APPEALS_PER_PAGE);
    openAppealList(currentAppealsStartAt);
}
function updateAppealsPagination(appealsFetchedCount) {
    const paginationContainer = document.getElementById("appealsPagination");

    const isFirstPage = (currentAppealsStartAt === 0);
    const isLastPage = (appealsFetchedCount < APPEALS_PER_PAGE);

    // Calculate display numbers
    const startItem = currentAppealsStartAt + 1;
    const endItem = currentAppealsStartAt + appealsFetchedCount;

    let pageInfo = "";
    if (appealsFetchedCount > 0) {
        pageInfo = `
            <span class="text-sm text-gray-700">
                Showing <span class="font-semibold">${startItem}</span> to <span class="font-semibold">${endItem}</span>
            </span>`;
    } else {
        pageInfo = `<span class="text-sm text-gray-700">No results found</span>`;
    }

    // Render the pagination controls
    paginationContainer.innerHTML = `
        <div>
            ${pageInfo}
        </div>

        <div class="inline-flex -space-x-px rounded-md shadow-sm">
            <button onclick="prevAppealsPage()" 
                    class="relative inline-flex items-center rounded-l-md px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 cursor-pointer focus:z-10
                           ${isFirstPage ? 'opacity-50 cursor-not-allowed' : ''}"
                    ${isFirstPage ? 'disabled' : ''}>
                Previous
            </button>
            <button onclick="nextAppealsPage()" 
                    class="relative inline-flex items-center rounded-r-md px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 cursor-pointer focus:z-10
                           ${isLastPage ? 'opacity-50 cursor-not-allowed' : ''}"
                    ${isLastPage ? 'disabled' : ''}>
                Next
            </button>
        </div>
    `;
}
async function SettleAppeal(vote) {
    // 1. Get data from the global object
    if (!currentAppealData || !currentAppealData.AppealId) {
        showAlert("Error", "No appeal is currently loaded");
        return;
    }

    // 2. Get the new moderator comment
    const commentInput = document.getElementById("appealModeratorComment");
    const moderatorComment = commentInput.value.trim();

    if (moderatorComment === "") {
        showAlert("Comment Required", "Please provide a moderator comment before settling the appeal.");
        commentInput.focus();
        return;
    }

    const endpoint = url + '/SettleAppeal';

    // 3. Construct the request body as per your new C# endpoint
    const requestBody = {
        userID: userID,
        userToken: tokenUser,
        appealID: currentAppealData.AppealId,
        settlement: vote, // The decision ("Yes" or "No")
        moderatorComment: moderatorComment // The new comment
    };

    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody)
        });

        const responseText = await response.text();

        if (response.ok) {
            showAlert("Success", "Appeal has been settled.");

            // 4. Close the detail modal and refresh the list
            document.getElementById('appealDetailModal').classList.add('hidden');
            openAppealList(currentAppealsStartAt); // Refresh the list
            currentAppealData = null; // Clear the global data

        } else {
            showAlert("Error", `Could not settle appeal. Server says: ${responseText}`);
        }
    } catch (error) {
        console.error("A network error occurred:", error);
        showAlert("Error", "A network error occurred. Please check your connection and try again.");
    }
}
async function openReportDetailById(reportId) {
    // 1. Fetch the full, detailed report directly by ID
    const fullReport = await GetReportDetails(tokenUser, userID, reportId);

    if (!fullReport) {
        showAlert("Could not load report", "Failed to retrieve details from the server.");
        return;
    }

    // 2. Populate basic info
    document.getElementById("closedReportId").textContent = fullReport.ReportId;
    document.getElementById("closedReporterId").textContent = fullReport.ReporterId;
    document.getElementById("closedReportedUserId").textContent = fullReport.ReportedUserId;
    document.getElementById("closedReportMotive").textContent = fullReport.Motive;

    // 3. Populate reporter comment
    const commentDisplay = document.getElementById("closedReporterComment");
    if (fullReport.ReporterComment && fullReport.ReporterComment.trim() !== "") {
        commentDisplay.textContent = fullReport.ReporterComment;
        commentDisplay.classList.remove('italic', 'text-gray-400');
    } else {
        commentDisplay.textContent = "No comment provided by the reporter.";
        commentDisplay.classList.add('italic', 'text-gray-400');
    }

    // 4. Populate Janitor Vote lists
    const yesContainer = document.getElementById("closedJanitorVotesYes");
    const noContainer = document.getElementById("closedJanitorVotesNo");
    yesContainer.innerHTML = "";
    noContainer.innerHTML = "";

    const yesVotes = (fullReport.JurorsYes || "").split(',').filter(id => id.trim() !== "");
    const noVotes = (fullReport.JurorsNo || "").split(',').filter(id => id.trim() !== "");

    if (yesVotes.length > 0) {
        yesVotes.forEach(id => { yesContainer.innerHTML += `<p>User ID: ${id}</p>`; });
    } else {
        yesContainer.innerHTML = `<p class="italic text-gray-500">No 'Guilty' votes.</p>`;
    }

    if (noVotes.length > 0) {
        noVotes.forEach(id => { noContainer.innerHTML += `<p>User ID: ${id}</p>`; });
    } else {
        noContainer.innerHTML = `<p class="italic text-gray-500">No 'Innocent' votes.</p>`;
    }

    // 5. Populate Janitor Text Comments
    const commentsContainer = document.getElementById("closedJanitorComments");
    commentsContainer.innerHTML = "";
    const comments = (fullReport.JurorsComments || "").split("||").filter(c => c.trim() !== "");

    if (comments.length === 0) {
        commentsContainer.innerHTML = `<p class="italic text-gray-500">No comments from janitors.</p>`;
    } else {
        comments.forEach(text => {
            const [jurorId, ...commentParts] = text.split(":");
            const comment = commentParts.join(':').trim();
            const p = document.createElement("p");
            p.innerHTML = `<span class="font-semibold">${jurorId}:</span> ${comment}`;
            commentsContainer.appendChild(p);
        });
    }

    // 6. Populate Evidence Images
    const carousel = document.getElementById("closedReportImages");
    carousel.innerHTML = "";
    const evidenceFileNames = (fullReport.Evidence || "").split(',').filter(f => f.trim() !== "");

    if (evidenceFileNames.length === 0) {
        carousel.innerHTML = `<div class="w-full h-full flex items-center justify-center text-gray-500">No evidence was provided.</div>`;
    } else {
        for (const [index, fileName] of evidenceFileNames.entries()) {
            const imgUrl = await RetrieveEvidence(tokenUser, userID, fullReport.ReportId, fileName);
            if (imgUrl) {
                const img = document.createElement("img");
                img.src = imgUrl;
                img.alt = `Evidence ${index + 1}`;
                img.className = "h-full w-auto flex-none rounded-lg shadow-md object-contain max-w-none";
                carousel.appendChild(img);
            }
        }
    }

    // 7. Hide appeal modal and show report detail modal
    document.getElementById('appealDetailModal').classList.add('hidden');
    document.getElementById('closedReportDetailModal').classList.remove('hidden');
}

// --- NEW: Make Appeal Modals Draggable ---
makeDraggable(document.getElementById("appealListModal"));
makeDraggable(document.getElementById("appealDetailModal"));


// Global toggle/initiate functions remain outside so your existing UI buttons can trigger them
// Global toggle/initiate functions stay outside so existing UI buttons can trigger them
function toggleTileHistoryTool(show) {
    const modal = document.getElementById("tileHistoryModal");
    const selectBtn = document.getElementById('initiateTileSelectBtn');

    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => modal.classList.remove("opacity-0", "scale-95"), 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => modal.classList.add("hidden"), 150);

        if (window.pixelHistoryToolInstance) window.pixelHistoryToolInstance.stopPlayback();

        if (appState.toolMode === 'historyTileSelect') {
            setToolMode('none');
            selectBtn.innerText = "Select on Map (1 Click)";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        }
    }
}

function initiateTileSelect() {
    const selectBtn = document.getElementById('initiateTileSelectBtn');
    if (appState.toolMode === 'historyTileSelect') {
        setToolMode('none');
        selectBtn.innerText = "Select on Map (1 Click)";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        showAlert("Selection Canceled", "Tile selection has been canceled.");
    } else {
        setToolMode('historyTileSelect');
        document.getElementById('historyTileXInput').value = "";
        document.getElementById('historyTileYInput').value = "";
        selectBtn.innerText = "Cancel Selection";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Coordinates", "Click anywhere on the map to select the center coordinates (X,Y) for the history query.");
        toggleTileHistoryTool(true);
    }
}

// ---------------------------------------------------------------------
//  Constants & helpers
// ---------------------------------------------------------------------

const HISTORY_NO_PREV = -2;          // "no earlier change at this pixel in the loaded window" (-1 is a real value: erased)
const HISTORY_BG_U32 = 0xFFF0F0F0;   // #f0f0f0, opaque (little-endian RGBA packed into a Uint32)
const HISTORY_CLEAR_U32 = 0x00000000; // fully transparent, used as the empty value of the event layer

// 0xRRGGBB -> Uint32 for an ImageData Uint32Array view (bytes are R,G,B,A in memory)
function historyRgbToU32(c) {
    return (0xFF000000 | ((c & 0xFF) << 16) | (c & 0xFF00) | ((c >> 16) & 0xFF)) >>> 0;
}

function historyPad(n) { return String(n).padStart(2, '0'); }

// unix seconds -> value for <input type="datetime-local" step="1"> in local time
function historyToLocalInput(sec) {
    const d = new Date(sec * 1000);
    return `${d.getFullYear()}-${historyPad(d.getMonth() + 1)}-${historyPad(d.getDate())}` +
        `T${historyPad(d.getHours())}:${historyPad(d.getMinutes())}:${historyPad(d.getSeconds())}`;
}

// datetime-local value -> unix seconds (null if empty or invalid)
function historyFromLocalInput(value) {
    if (!value) return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function historyFormatTime(sec) {
    return new Date(sec * 1000).toLocaleString();
}

function historyFormatDuration(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return `${sec}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
    return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

// ---------------------------------------------------------------------
//  One layer's history + its pixel buffer.
//
//  `applied` = how many events (oldest first) are currently painted.
//  Moving forward paints events [applied, target); moving backward undoes
//  events (target, applied] one by one, newest first, using each event's
//  own previous value. Because every undo restores exactly what that one
//  event overwrote, the buffer is correct after any sequence of jumps.
// ---------------------------------------------------------------------
class HistoryLayer {
    constructor(key, label, rows, size, baseX, baseY, emptyValue) {
        const n = rows.length;
        this.key = key;
        this.label = label;
        this.n = n;
        this.size = size;
        this.emptyValue = emptyValue;

        this.pos = new Int32Array(n);       // y * size + x in the buffer, -1 if outside the area
        this.color = new Int32Array(n);
        this.user = new Int32Array(n);
        this.time = new Float64Array(n);
        this.prevColor = new Int32Array(n);
        this.prevUser = new Int32Array(n);

        const lastAt = new Int32Array(size * size).fill(-1);
        for (let i = 0; i < n; i++) {
            const r = rows[i];
            const relX = r[0] - baseX;
            const relY = (size - 1) - (r[1] - baseY); // world Y goes up, canvas Y goes down
            const p = (relX >= 0 && relX < size && relY >= 0 && relY < size) ? relY * size + relX : -1;

            this.pos[i] = p;
            this.color[i] = r[2];
            this.user[i] = r[3];
            this.time[i] = r[4];

            const j = p >= 0 ? lastAt[p] : -1;
            if (j >= 0) {
                this.prevColor[i] = this.color[j];
                this.prevUser[i] = this.user[j];
            } else {
                this.prevColor[i] = HISTORY_NO_PREV;
                this.prevUser[i] = 0;
            }
            if (p >= 0) lastAt[p] = i;
        }

        this.applied = 0;
        this.pixels = null;
        this.canvas = null;
        this.ctx = null;
        this.imageData = null;
        this.resetDirty();
    }

    get minTime() { return this.n ? this.time[0] : null; }
    get maxTime() { return this.n ? this.time[this.n - 1] : null; }

    attachBuffer() {
        this.canvas = document.createElement('canvas');
        this.canvas.width = this.size;
        this.canvas.height = this.size;
        this.ctx = this.canvas.getContext('2d');
        this.imageData = this.ctx.createImageData(this.size, this.size);
        this.pixels = new Uint32Array(this.imageData.data.buffer);
    }

    // first index with time > t
    upperBound(t) {
        let lo = 0, hi = this.n;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this.time[mid] <= t) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    // first index with time >= t
    lowerBound(t) {
        let lo = 0, hi = this.n;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this.time[mid] < t) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    resetDirty() { this.dx0 = Infinity; this.dy0 = Infinity; this.dx1 = -1; this.dy1 = -1; }

    markDirty(p) {
        const x = p % this.size;
        const y = (p - x) / this.size;
        if (x < this.dx0) this.dx0 = x;
        if (x > this.dx1) this.dx1 = x;
        if (y < this.dy0) this.dy0 = y;
        if (y > this.dy1) this.dy1 = y;
    }

    // paint(color, userId, emptyValue) -> Uint32
    seek(t, paint) {
        const target = this.upperBound(t);
        const { pos, pixels } = this;
        const empty = this.emptyValue;

        if (target > this.applied) {
            for (let i = this.applied; i < target; i++) {
                const p = pos[i];
                if (p < 0) continue;
                pixels[p] = paint(this.color[i], this.user[i], empty);
                this.markDirty(p);
            }
        } else if (target < this.applied) {
            // Undoing more events than a fresh replay would cost: just rebuild.
            if (this.applied - target > target + (pixels.length >>> 3)) {
                this.rebuild(t, paint);
                return;
            }
            for (let i = this.applied - 1; i >= target; i--) {
                const p = pos[i];
                if (p < 0) continue;
                const pc = this.prevColor[i];
                pixels[p] = pc === HISTORY_NO_PREV ? empty : paint(pc, this.prevUser[i], empty);
                this.markDirty(p);
            }
        }
        this.applied = target;
    }

    rebuild(t, paint) {
        this.pixels.fill(this.emptyValue);
        this.applied = 0;
        this.dx0 = 0; this.dy0 = 0; this.dx1 = this.size - 1; this.dy1 = this.size - 1;
        this.seek(t, paint);
    }

    // Push changed pixels to the layer's canvas (only the dirty rectangle).
    flush() {
        if (this.dx1 < 0 || !this.ctx) return;
        this.ctx.putImageData(this.imageData, 0, 0,
            this.dx0, this.dy0, this.dx1 - this.dx0 + 1, this.dy1 - this.dy0 + 1);
        this.resetDirty();
    }

    // Index of the event currently shown at buffer position p, or -1.
    eventAt(p) {
        for (let i = this.applied - 1; i >= 0; i--) {
            if (this.pos[i] === p) return i;
        }
        return -1;
    }

    // Index of the latest event with time < t, or -1
    lastBefore(t) { return this.lowerBound(t) - 1; }
}

// ---------------------------------------------------------------------
//  The tool
// ---------------------------------------------------------------------
class PixelHistoryTool {
    constructor() {
        this.GRID_SIZE = 1;
        this.TILE_SIZE = 1000;
        this.TOTAL_SIZE = this.GRID_SIZE * this.TILE_SIZE;
        this.MIN_ZOOM = 1;
        this.MAX_ZOOM = 50;
        this.PLAY_SECONDS = 20; // a full pass of the current range takes about this long

        // Data
        this.layers = { main: null, event: null };
        this.layerOrder = ['main', 'event']; // bottom to top
        this.baseX = 0;
        this.baseY = 0;
        this.loadedEventId = null;

        // Timeline
        this.absoluteMinTime = 0;
        this.absoluteMaxTime = 0;
        this.viewMin = 0;
        this.viewMax = 0;
        this.currentTime = 0;
        this.pendingTime = null;
        this.frameRequested = false;
        this.needsDraw = false;
        this.isPlaying = false;
        this.lastPlayFrame = 0;

        // Display
        this.isUserView = false;
        this.userColorSeed = Math.floor(Math.random() * 1000000);
        this.userColorCache = new Map();

        // Loading
        this.abortController = null;

        // View State
        this.zoom = 1;
        this.offsetX = 0;
        this.offsetY = 0;
        this.isPanning = false;
        this.lastPanX = 0;
        this.lastPanY = 0;

        // Touch State
        this.isPinching = false;
        this.initialPinchDistance = 0;
        this.initialZoom = 1;
        this.touchStartX = 0;
        this.touchStartY = 0;

        this.paint = (color, user, empty) => {
            if (this.isUserView) return this.getUserU32(user);
            if (color < 0) return empty; // -1 = erased
            return historyRgbToU32(color);
        };
    }

    init() {
        const $ = (id) => document.getElementById(id);
        this.els = {
            gridSizeInput: $('historyGridSizeInput'),
            loadBtn: $('loadTileHistoryBtn'),
            statusMsg: $('historyStatusMessage'),
            tileXInput: $('historyTileXInput'),
            tileYInput: $('historyTileYInput'),
            layerMainChk: $('historyLayerMainChk'),
            layerEventChk: $('historyLayerEventChk'),
            eventIdInput: $('historyEventIdInput'),
            fromInput: $('historyFromInput'),
            toInput: $('historyToInput'),
            timelineControls: $('historyTimelineControls'),
            timelineSlider: $('historyTimelineSlider'),
            minTimeDisplay: $('historyMinTime'),
            maxTimeDisplay: $('historyMaxTime'),
            currentTimeDisplay: $('historyCurrentTimeDisplay'),
            stepMsInput: $('historyStepMsInput'),
            prevChangeBtn: $('historyPrevChangeBtn'),
            nextChangeBtn: $('historyNextChangeBtn'),
            stepBackBtn: $('historyStepBackBtn'),
            stepForwardBtn: $('historyStepForwardBtn'),
            playBtn: $('historyPlayBtn'),
            toggleUserViewBtn: $('historyToggleUserViewBtn'),
            canvas: $('historyPixelCanvas'),
            resetViewBtn: $('historyResetViewBtn'),
            startTimeInput: $('historyStartTimeInput'),
            endTimeInput: $('historyEndTimeInput'),
            setRangeBtn: $('historySetRangeBtn'),
            resetRangeBtn: $('historyResetRangeBtn'),
            rangeStartHereBtn: $('historyRangeStartHereBtn'),
            rangeEndHereBtn: $('historyRangeEndHereBtn'),
            rangeCount: $('historyRangeCount')
        };

        this.ctx = this.els.canvas.getContext('2d');
        this.resizeCanvas();

        // Sensible default: last 24 hours. A full-history 3x3 load on a busy area is very large.
        this.setFetchPreset(86400);

        this.bindEvents();
        this.drawVisibleCanvas();
    }

    resizeCanvas() {
        this.els.canvas.width = this.TOTAL_SIZE;
        this.els.canvas.height = this.TOTAL_SIZE;

        // Checkerboard shown under the event layer when the main layer is hidden.
        const cell = Math.max(8, Math.round(this.TOTAL_SIZE / 100));
        const pc = document.createElement('canvas');
        pc.width = pc.height = cell * 2;
        const pctx = pc.getContext('2d');
        pctx.fillStyle = '#e5e7eb'; pctx.fillRect(0, 0, cell * 2, cell * 2);
        pctx.fillStyle = '#f9fafb'; pctx.fillRect(0, 0, cell, cell); pctx.fillRect(cell, cell, cell, cell);
        this.checkerPattern = this.ctx.createPattern(pc, 'repeat');
    }

    bindEvents() {
        const els = this.els;

        els.loadBtn.addEventListener('click', () => this.loadHistory());

        document.querySelectorAll('.history-fetch-preset').forEach(btn =>
            btn.addEventListener('click', () => this.setFetchPreset(parseInt(btn.dataset.fetchRange, 10))));

        els.layerMainChk.addEventListener('change', () => this.onLayerToggle('main'));
        els.layerEventChk.addEventListener('change', () => this.onLayerToggle('event'));

        // Timeline
        els.timelineSlider.addEventListener('input', () => {
            this.stopPlayback();
            this.setTime(Number(els.timelineSlider.value));
        });
        els.stepMsInput.addEventListener('change', () => {
            const step = parseInt(els.stepMsInput.value, 10);
            if (step > 0) els.timelineSlider.step = step;
            else { els.stepMsInput.value = 1; els.timelineSlider.step = 1; }
        });
        els.stepBackBtn.addEventListener('click', () => this.stepTimeline(-1));
        els.stepForwardBtn.addEventListener('click', () => this.stepTimeline(1));
        els.prevChangeBtn.addEventListener('click', () => this.jumpToChange(-1));
        els.nextChangeBtn.addEventListener('click', () => this.jumpToChange(1));
        els.playBtn.addEventListener('click', () => this.isPlaying ? this.stopPlayback() : this.startPlayback());

        // Range
        els.setRangeBtn.addEventListener('click', () => this.setCustomRange());
        [els.startTimeInput, els.endTimeInput].forEach(inp =>
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.setCustomRange(); }));
        els.resetRangeBtn.addEventListener('click', () => this.setViewRange(this.absoluteMinTime, this.absoluteMaxTime));
        els.rangeStartHereBtn.addEventListener('click', () => this.setViewRange(this.currentTime, this.viewMax));
        els.rangeEndHereBtn.addEventListener('click', () => this.setViewRange(this.viewMin, this.currentTime));
        document.querySelectorAll('.history-view-preset').forEach(btn =>
            btn.addEventListener('click', () => {
                const w = parseInt(btn.dataset.viewWindow, 10);
                this.setViewRange(this.currentTime - w, this.currentTime + w);
            }));

        els.resetViewBtn.addEventListener('click', () => this.resetView());
        els.toggleUserViewBtn.addEventListener('click', () => this.toggleUserView());

        this.setupCanvasInteractions();
    }

    setupCanvasInteractions() {
        const canvas = this.els.canvas;

        // --- Mouse: pan ---
        canvas.addEventListener('mousedown', (e) => {
            if (e.target !== canvas) return;
            e.preventDefault();
            e.stopPropagation(); // don't start dragging the modal
            this.isPanning = true;
            this.panMoved = false;
            this.lastPanX = e.clientX;
            this.lastPanY = e.clientY;
            canvas.style.cursor = 'grabbing';
        });

        window.addEventListener('mousemove', (e) => {
            if (!this.isPanning) return;
            e.preventDefault();
            if (Math.abs(e.clientX - this.lastPanX) + Math.abs(e.clientY - this.lastPanY) > 0) this.panMoved = true;
            this.handlePan(e.clientX, e.clientY);
        });

        window.addEventListener('mouseup', () => {
            if (this.isPanning) {
                this.isPanning = false;
                canvas.style.cursor = 'grab';
            }
        });

        // --- Wheel: zoom ---
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = canvas.getBoundingClientRect();
            const zoomFactor = Math.exp(-e.deltaY * 0.002);
            this.applyZoomAtCSS(e.clientX - rect.left, e.clientY - rect.top, rect, zoomFactor);
        }, { passive: false });

        // --- Click: copy user (ignored if the mouse was dragged) ---
        canvas.addEventListener('click', (e) => {
            if (this.panMoved) { this.panMoved = false; return; }
            const rect = canvas.getBoundingClientRect();
            this.handleCanvasClick(e.clientX - rect.left, e.clientY - rect.top, rect);
        });

        // --- Touch: pan, pinch, tap ---
        canvas.addEventListener('touchstart', (e) => {
            if (e.target !== canvas) return;
            e.preventDefault();
            e.stopPropagation();
            const touches = e.touches;

            if (touches.length === 1) {
                this.isPanning = true;
                this.isPinching = false;
                this.lastPanX = touches[0].clientX;
                this.lastPanY = touches[0].clientY;
                this.touchStartX = touches[0].clientX;
                this.touchStartY = touches[0].clientY;
            } else if (touches.length === 2) {
                this.isPinching = true;
                this.isPanning = false;
                this.initialPinchDistance = Math.hypot(
                    touches[0].clientX - touches[1].clientX,
                    touches[0].clientY - touches[1].clientY
                );
                this.initialZoom = this.zoom;
            }
        }, { passive: false });

        canvas.addEventListener('touchmove', (e) => {
            if (e.target !== canvas) return;
            e.preventDefault();
            const touches = e.touches;

            if (this.isPinching && touches.length === 2) {
                if (this.initialPinchDistance === 0) return;
                const currentDist = Math.hypot(
                    touches[0].clientX - touches[1].clientX,
                    touches[0].clientY - touches[1].clientY
                );
                const newZoom = this.initialZoom * (currentDist / this.initialPinchDistance);
                const rect = canvas.getBoundingClientRect();
                const midX = ((touches[0].clientX + touches[1].clientX) / 2) - rect.left;
                const midY = ((touches[0].clientY + touches[1].clientY) / 2) - rect.top;
                this.applyZoomAtCSS(midX, midY, rect, newZoom / this.zoom);
            } else if (this.isPanning && touches.length === 1) {
                this.handlePan(touches[0].clientX, touches[0].clientY);
            }
        }, { passive: false });

        canvas.addEventListener('touchend', (e) => {
            if (e.target !== canvas) return;

            if (e.changedTouches.length === 1 && !this.isPinching) {
                const endX = e.changedTouches[0].clientX;
                const endY = e.changedTouches[0].clientY;
                if (Math.hypot(endX - this.touchStartX, endY - this.touchStartY) < 10) {
                    const rect = canvas.getBoundingClientRect();
                    this.handleCanvasClick(endX - rect.left, endY - rect.top, rect);
                }
            }

            this.isPinching = false;
            this.initialPinchDistance = 0;
            this.isPanning = false;

            if (e.touches.length === 1) {
                this.isPanning = true;
                this.lastPanX = e.touches[0].clientX;
                this.lastPanY = e.touches[0].clientY;
            }
        });
    }

    // --- ZOOM & PAN ---

    applyZoomAtCSS(cssX, cssY, rect, zoomFactor) {
        const mouseX = cssX * (this.TOTAL_SIZE / rect.width);
        const mouseY = cssY * (this.TOTAL_SIZE / rect.height);

        const worldX = (mouseX - this.offsetX) / this.zoom;
        const worldY = (mouseY - this.offsetY) / this.zoom;

        const newZoom = Math.max(this.MIN_ZOOM, Math.min(this.zoom * zoomFactor, this.MAX_ZOOM));

        this.offsetX = mouseX - worldX * newZoom;
        this.offsetY = mouseY - worldY * newZoom;
        this.zoom = newZoom;
        this.requestDraw();
    }

    handlePan(clientX, clientY) {
        const rect = this.els.canvas.getBoundingClientRect();
        this.offsetX += (clientX - this.lastPanX) * (this.TOTAL_SIZE / rect.width);
        this.offsetY += (clientY - this.lastPanY) * (this.TOTAL_SIZE / rect.height);
        this.lastPanX = clientX;
        this.lastPanY = clientY;
        this.requestDraw();
    }

    resetView() {
        this.zoom = 1;
        this.offsetX = 0;
        this.offsetY = 0;
        this.requestDraw();
    }

    // --- CLICK: who placed this pixel? ---

    handleCanvasClick(cssX, cssY, rect) {
        if (!this.hasAnyData()) return;

        const mouseX = cssX * (this.TOTAL_SIZE / rect.width);
        const mouseY = cssY * (this.TOTAL_SIZE / rect.height);
        const x = Math.floor((mouseX - this.offsetX) / this.zoom);
        const y = Math.floor((mouseY - this.offsetY) / this.zoom);
        if (x < 0 || x >= this.TOTAL_SIZE || y < 0 || y >= this.TOTAL_SIZE) return;

        const p = y * this.TOTAL_SIZE + x;
        const worldX = this.baseX + x;
        const worldY = this.baseY + (this.TOTAL_SIZE - 1 - y);

        // Topmost visible layer first. An erased event pixel is see-through, so fall through to the layer below.
        let hit = null;
        for (let k = this.layerOrder.length - 1; k >= 0; k--) {
            const key = this.layerOrder[k];
            const layer = this.layers[key];
            if (!layer || !this.isLayerVisible(key)) continue;
            const i = layer.eventAt(p);
            if (i < 0) continue;
            if (key === 'event' && layer.color[i] < 0 && !this.isUserView) continue;
            hit = { layer, i };
            break;
        }

        if (!hit) {
            showAlert("No Data", `No visible layer has a change at (${worldX}, ${worldY}) up to the selected time.`);
            return;
        }

        const { layer, i } = hit;
        const userId = layer.user[i];
        const color = layer.color[i];
        const colorText = color < 0 ? 'erased' : `#${color.toString(16).toUpperCase().padStart(6, '0')}`;
        const detail = `${layer.label} layer at (${worldX}, ${worldY}): ${colorText} by user ${userId}, ${historyFormatTime(layer.time[i])}.`;

        if (!userId) {
            showAlert("No User", detail);
            return;
        }
        navigator.clipboard.writeText(String(userId))
            .then(() => showAlert("User ID Copied", `${detail} User ID copied to clipboard.`))
            .catch(() => showAlert("User Selected", detail));
    }

    // --- LAYERS ---

    isLayerVisible(key) {
        return key === 'main' ? this.els.layerMainChk.checked : this.els.layerEventChk.checked;
    }

    hasAnyData() {
        return (this.layers.main && this.layers.main.n > 0) || (this.layers.event && this.layers.event.n > 0);
    }

    onLayerToggle(key) {
        const layer = this.layers[key];
        if (!layer) {
            if (this.isLayerVisible(key) && this.hasLoadedOnce) {
                this.showStatus(`The ${key} layer wasn't part of the last load. Press Load to fetch it.`, false);
            }
            return;
        }
        // Hidden layers aren't advanced while scrubbing, so catch this one up to the current time.
        if (this.isLayerVisible(key)) {
            layer.seek(this.currentTime, this.paint);
            layer.flush();
        }
        this.updateRangeCount();
        this.requestDraw();
    }

    // --- LOADING ---

    setFetchPreset(seconds) {
        if (!seconds) {
            this.els.fromInput.value = '';
        } else {
            this.els.fromInput.value = historyToLocalInput(Math.floor(Date.now() / 1000) - seconds);
        }
        this.els.toInput.value = '';
    }

    async loadHistory() {
        const els = this.els;
        const moderatorId = typeof userID !== 'undefined' ? userID : null;
        const token = typeof tokenUser !== 'undefined' ? tokenUser : null;
        const tileX = els.tileXInput.value;
        const tileY = els.tileYInput.value;

        if (!moderatorId || !token || tileX === "" || tileY === "") {
            this.showStatus('Error: Missing credentials or coordinates.', true);
            return;
        }

        const wantMain = els.layerMainChk.checked;
        const wantEvent = els.layerEventChk.checked;
        if (!wantMain && !wantEvent) {
            this.showStatus('Error: Check at least one layer to load.', true);
            return;
        }

        const from = historyFromLocalInput(els.fromInput.value) ?? 0;
        const to = historyFromLocalInput(els.toInput.value);
        if (to !== null && to <= from) {
            this.showStatus('Error: "To" must be after "From".', true);
            return;
        }

        // Cancel an in-flight load so a slow old response can't overwrite a newer one.
        if (this.abortController) this.abortController.abort();
        const controller = this.abortController = new AbortController();

        this.stopPlayback();
        els.loadBtn.disabled = true;
        els.loadBtn.textContent = 'Loading...';
        this.showStatus('Fetching data from server...', false);
        els.timelineControls.style.display = 'none';

        const gridSize = parseInt(els.gridSizeInput.value, 10) || 1;
        const layersParam = wantMain && wantEvent ? 'both' : (wantMain ? 'main' : 'event');

        const formData = new FormData();
        formData.append('moderatorId', moderatorId);
        formData.append('token', token);
        formData.append('tileX', tileX);
        formData.append('tileY', tileY);
        formData.append('timestamp', from);
        if (to !== null) formData.append('endTimestamp', to);
        formData.append('gridSize', gridSize);
        formData.append('layers', layersParam);
        if (wantEvent && els.eventIdInput.value.trim() !== '') formData.append('eventId', els.eventIdInput.value.trim());

        try {
            const response = await fetch(`${url}/GetPixelHistoryForTiles`, {
                method: 'POST', body: formData, signal: controller.signal
            });
            if (!response.ok) throw new Error(`Server Error: ${await response.text()}`);

            let data;
            try { data = await response.json(); }
            catch { throw new Error('The response was cut off or malformed (the query may have timed out). Try a shorter time window.'); }
            if (controller !== this.abortController) return;

            // Geometry
            this.GRID_SIZE = gridSize;
            this.TOTAL_SIZE = gridSize * this.TILE_SIZE;
            const radius = Math.floor(gridSize / 2);
            this.baseX = parseInt(tileX, 10) - radius * this.TILE_SIZE;
            this.baseY = parseInt(tileY, 10) - radius * this.TILE_SIZE;
            this.resizeCanvas();
            this.resetView();

            // Layers
            this.layers.main = Array.isArray(data.main)
                ? new HistoryLayer('main', 'Main', data.main, this.TOTAL_SIZE, this.baseX, this.baseY, HISTORY_BG_U32)
                : null;
            this.layers.event = Array.isArray(data.event)
                ? new HistoryLayer('event', 'Event', data.event, this.TOTAL_SIZE, this.baseX, this.baseY, HISTORY_CLEAR_U32)
                : null;
            for (const key of this.layerOrder) if (this.layers[key]) this.layers[key].attachBuffer();

            this.loadedEventId = data.eventId ?? null;
            if (this.loadedEventId) els.eventIdInput.value = this.loadedEventId;
            this.hasLoadedOnce = true;

            const mainCount = this.layers.main ? this.layers.main.n : 0;
            const eventCount = this.layers.event ? this.layers.event.n : 0;

            if (!this.hasAnyData()) {
                for (const key of this.layerOrder) {
                    const layer = this.layers[key];
                    if (layer) { layer.rebuild(0, this.paint); layer.flush(); }
                }
                this.requestDraw();
                this.showStatus('Success: No history found for this area and time window.', false);
                return;
            }

            const mins = [], maxs = [];
            for (const key of this.layerOrder) {
                const layer = this.layers[key];
                if (layer && layer.n) { mins.push(layer.minTime); maxs.push(layer.maxTime); }
            }
            this.absoluteMinTime = Math.min(...mins);
            this.absoluteMaxTime = Math.max(...maxs);

            // Start at the latest state; scrub back from there.
            this.currentTime = this.absoluteMaxTime;
            this.rebuildAllLayers();
            els.timelineSlider.step = Math.max(1, parseInt(els.stepMsInput.value, 10) || 1);
            this.setViewRange(this.absoluteMinTime, this.absoluteMaxTime, { silent: true });
            els.timelineControls.style.display = 'block';

            const parts = [];
            if (this.layers.main) parts.push(`${mainCount.toLocaleString()} main`);
            if (this.layers.event) parts.push(`${eventCount.toLocaleString()} event (event #${this.loadedEventId})`);
            this.showStatus(`Loaded ${parts.join(' + ')} changes over a ${gridSize}x${gridSize} area. Showing the latest state.`, false);
        } catch (error) {
            if (error.name === 'AbortError') return;
            console.error(error);
            this.showStatus(`Error: ${error.message}`, true);
        } finally {
            if (controller === this.abortController) {
                this.abortController = null;
                els.loadBtn.disabled = false;
                els.loadBtn.textContent = 'Load Tile History';
            }
        }
    }

    // --- TIMELINE ---

    rebuildAllLayers() {
        for (const key of this.layerOrder) {
            const layer = this.layers[key];
            if (!layer) continue;
            layer.rebuild(this.currentTime, this.paint);
            layer.flush();
        }
        this.requestDraw();
    }

    // All time changes go through here. Work is coalesced into one frame,
    // so dragging the slider fast never queues up stale intermediate seeks.
    setTime(t) {
        if (!this.hasAnyData()) return;
        t = Math.max(this.viewMin, Math.min(this.viewMax, Math.round(t)));
        this.pendingTime = t;
        this.requestFrame();
    }

    requestDraw() {
        this.needsDraw = true;
        this.requestFrame();
    }

    requestFrame() {
        if (this.frameRequested) return;
        this.frameRequested = true;
        requestAnimationFrame(() => this.onFrame());
    }

    onFrame() {
        this.frameRequested = false;
        if (this.pendingTime !== null) {
            const t = this.pendingTime;
            this.pendingTime = null;
            this.applyTime(t);
            this.needsDraw = true;
        }
        if (this.needsDraw) {
            this.needsDraw = false;
            this.drawVisibleCanvas();
        }
    }

    applyTime(t) {
        this.currentTime = t;
        for (const key of this.layerOrder) {
            const layer = this.layers[key];
            if (!layer || !this.isLayerVisible(key)) continue;
            layer.seek(t, this.paint);
            layer.flush();
        }
        // Only move the thumb if it isn't already there (avoids fighting the user's drag).
        if (Number(this.els.timelineSlider.value) !== t) this.els.timelineSlider.value = t;
        this.updateCurrentTimeDisplay();
    }

    updateCurrentTimeDisplay() {
        const t = this.currentTime;
        const fromStart = historyFormatDuration(t - this.absoluteMinTime);
        this.els.currentTimeDisplay.textContent = `${historyFormatTime(t)}  ·  +${fromStart}  ·  ${t}`;
    }

    stepTimeline(direction) {
        this.stopPlayback();
        const span = this.viewMax - this.viewMin;
        const step = span > 0 ? Math.max(1, Math.round(span * 0.10)) : 1;
        this.setTime(this.currentTime + step * direction);
    }

    // Jump to the next/previous moment something changed in a visible layer (within the view range).
    jumpToChange(direction) {
        this.stopPlayback();
        let best = null;
        for (const key of this.layerOrder) {
            const layer = this.layers[key];
            if (!layer || !layer.n || !this.isLayerVisible(key)) continue;
            if (direction > 0) {
                const i = layer.upperBound(this.currentTime);
                if (i < layer.n) best = best === null ? layer.time[i] : Math.min(best, layer.time[i]);
            } else {
                const i = layer.lastBefore(this.currentTime);
                if (i >= 0) best = best === null ? layer.time[i] : Math.max(best, layer.time[i]);
            }
        }
        if (best === null || best < this.viewMin || best > this.viewMax) {
            this.showStatus(direction > 0 ? 'No later change in the current range.' : 'No earlier change in the current range.', false);
            return;
        }
        this.setTime(best);
    }

    startPlayback() {
        if (!this.hasAnyData()) return;
        if (this.currentTime >= this.viewMax) this.setTime(this.viewMin);
        this.isPlaying = true;
        this.els.playBtn.textContent = '⏸ Pause';
        this.lastPlayFrame = performance.now();
        // Carry fractional seconds between frames so short ranges still advance smoothly.
        this.playClock = this.pendingTime ?? this.currentTime;

        const tick = (now) => {
            if (!this.isPlaying) return;
            const dt = (now - this.lastPlayFrame) / 1000;
            this.lastPlayFrame = now;
            const rate = Math.max(1, (this.viewMax - this.viewMin) / this.PLAY_SECONDS);
            this.playClock = Math.min(this.viewMax, this.playClock + rate * dt);
            this.setTime(this.playClock);
            if (this.playClock >= this.viewMax) { this.stopPlayback(); return; }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }

    stopPlayback() {
        if (!this.isPlaying) return;
        this.isPlaying = false;
        if (this.els) this.els.playBtn.textContent = '▶ Play';
    }

    // --- RANGE ---

    // Narrow the slider to [min, max]. Values are clamped to the loaded data instead of rejected,
    // and the current time is kept (clamped into the new range) instead of jumping to the start.
    setViewRange(min, max, { silent = false } = {}) {
        if (!this.hasAnyData()) return;
        const absMin = this.absoluteMinTime, absMax = this.absoluteMaxTime;
        let lo = Math.max(absMin, Math.min(Math.round(min), absMax));
        let hi = Math.max(absMin, Math.min(Math.round(max), absMax));
        const clamped = lo !== Math.round(min) || hi !== Math.round(max);

        if (hi <= lo) {
            if (absMax === absMin) { lo = absMin; hi = absMin + 1; } // single-instant history
            else { this.showStatus('Range start must be before range end.', true); return; }
        }

        this.viewMin = lo;
        this.viewMax = hi;

        const slider = this.els.timelineSlider;
        slider.min = lo;
        slider.max = hi;

        this.els.minTimeDisplay.textContent = `Min: ${historyFormatTime(lo)}`;
        this.els.maxTimeDisplay.textContent = `Max: ${historyFormatTime(hi)}`;
        this.els.startTimeInput.value = historyToLocalInput(lo);
        this.els.endTimeInput.value = historyToLocalInput(hi);
        this.els.startTimeInput.min = this.els.endTimeInput.min = historyToLocalInput(absMin);
        this.els.startTimeInput.max = this.els.endTimeInput.max = historyToLocalInput(absMax);

        this.updateRangeCount();
        this.setTime(this.currentTime);

        if (!silent && clamped) this.showStatus('Range was clamped to the loaded history.', false);
    }

    setCustomRange() {
        const lo = historyFromLocalInput(this.els.startTimeInput.value);
        const hi = historyFromLocalInput(this.els.endTimeInput.value);
        if (lo === null || hi === null) {
            this.showStatus('Enter both a range start and a range end.', true);
            return;
        }
        this.setViewRange(lo, hi);
    }

    updateRangeCount() {
        let count = 0;
        for (const key of this.layerOrder) {
            const layer = this.layers[key];
            if (!layer || !this.isLayerVisible(key)) continue;
            count += layer.upperBound(this.viewMax) - layer.lowerBound(this.viewMin);
        }
        this.els.rangeCount.textContent =
            `${count.toLocaleString()} changes · ${historyFormatDuration(this.viewMax - this.viewMin)}`;
    }

    // --- VIEW MODE ---

    toggleUserView() {
        this.isUserView = !this.isUserView;
        const btn = this.els.toggleUserViewBtn;

        if (this.isUserView) {
            this.userColorSeed = Math.floor(Math.random() * 1000000);
            this.userColorCache.clear();
            btn.classList.replace('bg-gray-200', 'bg-blue-500');
            btn.classList.replace('text-gray-800', 'text-white');
            btn.textContent = 'View by Color';
        } else {
            btn.classList.replace('bg-blue-500', 'bg-gray-200');
            btn.classList.replace('text-white', 'text-gray-800');
            btn.textContent = 'View by User';
        }

        if (this.pendingTime !== null) { this.currentTime = this.pendingTime; this.pendingTime = null; }
        this.rebuildAllLayers();
    }

    // --- RENDER ---

    drawVisibleCanvas() {
        if (!this.ctx) return;
        const ctx = this.ctx;
        const size = this.TOTAL_SIZE;
        ctx.imageSmoothingEnabled = false;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.els.canvas.width, this.els.canvas.height);

        const mainShown = this.layers.main && this.isLayerVisible('main');

        // Without the main layer underneath, show a checkerboard so transparency is obvious.
        if (!mainShown) {
            ctx.fillStyle = this.checkerPattern || '#f0f0f0';
            ctx.fillRect(this.offsetX, this.offsetY, size * this.zoom, size * this.zoom);
        }

        ctx.setTransform(this.zoom, 0, 0, this.zoom, this.offsetX, this.offsetY);
        for (const key of this.layerOrder) {
            const layer = this.layers[key];
            if (layer && layer.canvas && this.isLayerVisible(key)) ctx.drawImage(layer.canvas, 0, 0);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // --- UTILS ---

    showStatus(msg, isError) {
        this.els.statusMsg.textContent = msg;
        this.els.statusMsg.style.display = 'block';
        this.els.statusMsg.className = `font-semibold p-3 rounded-md ${isError ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`;
    }

    getUserU32(userId) {
        let v = this.userColorCache.get(userId);
        if (v !== undefined) return v;
        const c = this.getColorForUser(userId);
        v = (0xFF000000 | (c.b << 16) | (c.g << 8) | c.r) >>> 0;
        this.userColorCache.set(userId, v);
        return v;
    }

    getColorForUser(userId) {
        if (userId === 0) return { r: 0, g: 0, b: 0 };
        if (!userId) return { r: 128, g: 128, b: 128 };

        let hash = 0, str = String(userId + this.userColorSeed);
        for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash) + str.charCodeAt(i);

        let t = Math.abs(hash) + 0x6D2B79F5;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        const rand = ((t ^ t >>> 14) >>> 0) / 4294967296;

        return { r: Math.floor(rand * 256), g: Math.floor((rand * 1.5 % 1) * 256), b: Math.floor((rand * 2 % 1) * 256) };
    }
}

// Initialize on load and attach to window
document.addEventListener('DOMContentLoaded', () => {
    window.pixelHistoryToolInstance = new PixelHistoryTool();
    window.pixelHistoryToolInstance.init();

    if (typeof makeDraggable === 'function') {
        makeDraggable(document.getElementById("tileHistoryModal"));
    }
});








let moveArtSelectionState = { point1: null, point2: null, dest: null };
function toggleMoveArtTool(show) {
    const modal = document.getElementById("moveArtModal");
    const selectBtn = document.getElementById('initiateMoveArtSelectBtn');

    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration

        // Also, cancel the selection mode if it's active
        if (appState.toolMode === 'areaMoveSelect') {
            setToolMode('none');
            selectBtn.innerText = "Select on Map (3 Clicks)";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
            moveArtSelectionState = { point1: null, point2: null, dest: null };
        }
    }
}
function initiateMoveArtSelect() {
    const selectBtn = document.getElementById('initiateMoveArtSelectBtn');

    if (appState.toolMode === 'areaMoveSelect') {
        // --- Cancel Selection ---
        setToolMode('none');
        selectBtn.innerText = "Select on Map (3 Clicks)";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        moveArtSelectionState = { point1: null, point2: null, dest: null };
        showAlert("Selection Canceled", "Area selection has been canceled.");
    } else {
        // --- Start Selection ---
        setToolMode('areaMoveSelect');
        moveArtSelectionState = { point1: null, point2: null, dest: null };
        document.getElementById('moveArtSourcePoint1Input').value = "";
        document.getElementById('moveArtSourcePoint2Input').value = "";
        document.getElementById('moveArtDestPointInput').value = "";

        selectBtn.innerText = "Cancel Selection";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Area", "Click the first *source* corner on the map.");
        toggleMoveArtTool(true); // Ensure modal is open
    }
}
async function confirmMoveArt() {
    const targetUserIdsInput = document.getElementById("moveArtTargetUserIdsInput").value;
    const point1 = document.getElementById("moveArtSourcePoint1Input").value;
    const point2 = document.getElementById("moveArtSourcePoint2Input").value;
    const dest = document.getElementById("moveArtDestPointInput").value;
    // 1. GET CHECKBOX STATE
    const attributeToMod = document.getElementById("moveArtAttributeToModInput").checked;

    const resultBox = document.getElementById("moveArtResultBox");
    resultBox.className = "mt-1 p-3 border border-gray-200 bg-gray-50 rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm";

    // --- Validation ---
    if (!targetUserIdsInput) {
        resultBox.textContent = "Error: Target User IDs are required.";
        resultBox.className = "error";
        return;
    }

    let targetUserIds;
    try {
        targetUserIds = targetUserIdsInput.split(',')
            .map(id => parseInt(id.trim()))
            .filter(id => !isNaN(id) && id > 0);
        if (targetUserIds.length === 0) {
            throw new Error("No valid, positive User IDs were provided.");
        }
    } catch (e) {
        resultBox.textContent = "Error: Invalid User IDs. Please provide a comma-separated list of numbers.";
        resultBox.className = "error";
        return;
    }

    if (!point1 || !point2 || !dest) {
        resultBox.textContent = "Error: All three coordinates are required. Please select them on the map.";
        resultBox.className = "error";
        return;
    }
    // --- End Validation ---

    // 2. DYNAMIC CONFIRMATION MESSAGE
    const ownershipText = attributeToMod ? "YOU (The Moderator)" : "the ORIGINAL AUTHORS";

    const confirmation = await showQuestion(
        `ARE YOU SURE?\n\nYou are about to move art for User IDs [${targetUserIds.join(', ')}].\n` +
        `Ownership of moved pixels will be assigned to: ${ownershipText}.\n\n` +
        `THIS CANNOT BE UNDONE.`,
        "Yes, Move Art",
        "Cancel"
    );

    if (confirmation) {
        // 3. PASS THE FLAG TO EXECUTE FUNCTION
        await executeMoveArt(targetUserIds, point1, point2, dest, attributeToMod);
    }
}
async function executeMoveArt(targetUserIds, point1, point2, dest, attributeToMod) {
    const resultBox = document.getElementById("moveArtResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error";
        return;
    }

    let sourceX1, sourceY1, sourceX2, sourceY2, destX, destY;
    try {
        [sourceX1, sourceY1] = point1.split(',').map(Number);
        [sourceX2, sourceY2] = point2.split(',').map(Number);
        [destX, destY] = dest.split(',').map(Number);
    } catch (e) {
        resultBox.textContent = "Error: Invalid coordinate format.";
        resultBox.className = "error";
        return;
    }

    const bodyPayload = {
        token: token,
        moderatorId: parseInt(moderatorId),
        sourceX1: sourceX1,
        sourceY1: sourceY1,
        sourceX2: sourceX2,
        sourceY2: sourceY2,
        destX: destX,
        destY: destY,
        targetUserIds: targetUserIds,
        // 4. SEND THE FLAG TO BACKEND
        attributeToModerator: attributeToMod
    };

    try {
        const response = await fetch(url + "/MoveArtInArea", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(bodyPayload)
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error";
        } else {
            const data = JSON.parse(responseText);
            resultBox.textContent = JSON.stringify(data, null, 2);
            resultBox.className = "success";
            showAlert("Success", "Art has been moved. The map will refresh.");
            // forceFullRedraw(); 
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error";
    }
}
makeDraggable(document.getElementById("moveArtModal"));


let moveAndRestoreSelectionState = { point1: null, point2: null, dest: null };

function toggleMoveAndRestoreTool(show) {
    const modal = document.getElementById("moveAndRestoreModal");
    const selectBtn = document.getElementById('initiateMoveAndRestoreSelectBtn');

    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150);

        if (appState.toolMode === 'areaMoveAndRestoreSelect') {
            setToolMode('none');
            selectBtn.innerText = "Select on Map (3 Clicks)";
            selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
            selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
            moveAndRestoreSelectionState = { point1: null, point2: null, dest: null };
        }
    }
}

function initiateMoveAndRestoreSelect() {
    const selectBtn = document.getElementById('initiateMoveAndRestoreSelectBtn');

    if (appState.toolMode === 'areaMoveAndRestoreSelect') {
        // Cancel Selection
        setToolMode('none');
        selectBtn.innerText = "Select on Map (3 Clicks)";
        selectBtn.classList.remove('bg-red-500', 'hover:bg-red-600');
        selectBtn.classList.add('bg-blue-500', 'hover:bg-blue-600');
        moveAndRestoreSelectionState = { point1: null, point2: null, dest: null };
        showAlert("Selection Canceled", "Area selection has been canceled.");
    } else {
        // Start Selection
        setToolMode('areaMoveAndRestoreSelect');
        moveAndRestoreSelectionState = { point1: null, point2: null, dest: null };
        document.getElementById('mnrSourcePoint1Input').value = "";
        document.getElementById('mnrSourcePoint2Input').value = "";
        document.getElementById('mnrDestPointInput').value = "";

        selectBtn.innerText = "Cancel Selection";
        selectBtn.classList.remove('bg-blue-500', 'hover:bg-blue-600');
        selectBtn.classList.add('bg-red-500', 'hover:bg-red-600');
        showAlert("Select Area", "Click the first *source* corner on the map.");
        toggleMoveAndRestoreTool(true);
    }
}

async function confirmMoveAndRestore() {
    const targetUserIdsInput = document.getElementById("mnrTargetUserIdsInput").value;
    const point1 = document.getElementById("mnrSourcePoint1Input").value;
    const point2 = document.getElementById("mnrSourcePoint2Input").value;
    const dest = document.getElementById("mnrDestPointInput").value;
    const moveUnderneath = document.getElementById("mnrMoveUnderneathInput").checked;

    const resultBox = document.getElementById("mnrResultBox");
    resultBox.className = "mt-1 p-3 border border-gray-200 bg-gray-50 rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm";

    if (!targetUserIdsInput) {
        resultBox.textContent = "Error: Target User IDs are required.";
        resultBox.className = "error text-red-600 bg-red-50";
        return;
    }

    let targetUserIds;
    try {
        targetUserIds = targetUserIdsInput.split(',')
            .map(id => parseInt(id.trim()))
            .filter(id => !isNaN(id) && id > 0);
        if (targetUserIds.length === 0) {
            throw new Error("No valid, positive User IDs were provided.");
        }
    } catch (e) {
        resultBox.textContent = "Error: Invalid User IDs. Please provide a comma-separated list of numbers.";
        resultBox.className = "error text-red-600 bg-red-50";
        return;
    }

    if (!point1 || !point2 || !dest) {
        resultBox.textContent = "Error: All three coordinates are required. Please select them on the map.";
        resultBox.className = "error text-red-600 bg-red-50";
        return;
    }

    const actionText = moveUnderneath
        ? `You are about to move the art BENEATH User IDs [${targetUserIds.join(', ')}] to the new destination.\n\nThe current top art will remain intact in its original location.`
        : `You are about to move the top art for User IDs [${targetUserIds.join(', ')}].\n\nThe background under the moved art will be automatically restored to its previous state.`;

    const confirmation = await showQuestion(
        `ARE YOU SURE?\n\n${actionText}\n\nTHIS CANNOT BE UNDONE.`,
        "Yes, Move Art",
        "Cancel"
    );

    if (confirmation) {
        await executeMoveAndRestore(targetUserIds, point1, point2, dest, moveUnderneath);
    }
}

async function executeMoveAndRestore(targetUserIds, point1, point2, dest, moveUnderneath = false) {
    const resultBox = document.getElementById("mnrResultBox");
    resultBox.textContent = "Processing...";
    resultBox.className = "result-processing";

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.textContent = "Error: You must be logged in as a moderator to use this tool.";
        resultBox.className = "error text-red-600 bg-red-50";
        return;
    }

    let x1, y1, x2, y2, destX, destY;
    try {
        [x1, y1] = point1.split(',').map(Number);
        [x2, y2] = point2.split(',').map(Number);
        [destX, destY] = dest.split(',').map(Number);
    } catch (e) {
        resultBox.textContent = "Error: Invalid coordinate format.";
        resultBox.className = "error text-red-600 bg-red-50";
        return;
    }

    // Payload now sends moveUnderneath boolean to the endpoint
    const bodyPayload = {
        token: token,
        moderatorId: parseInt(moderatorId),
        x1: x1,
        y1: y1,
        x2: x2,
        y2: y2,
        destX: destX,
        destY: destY,
        targetUserIds: targetUserIds,
        moveUnderneath: moveUnderneath
    };

    try {
        const response = await fetch(url + "/MoveAndRestoreArea", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(bodyPayload)
        });

        const responseText = await response.text();

        if (!response.ok) {
            resultBox.textContent = `Error ${response.status}: ${responseText}`;
            resultBox.className = "error text-red-600 bg-red-50";
        } else {
            const data = JSON.parse(responseText);
            resultBox.textContent = JSON.stringify(data, null, 2);
            resultBox.className = "success text-green-700 bg-green-50";
            showAlert("Success", "Art operation completed successfully. The map will refresh.");
            // forceFullRedraw(); 
        }
    } catch (err) {
        resultBox.textContent = "Request failed: " + err.message;
        resultBox.className = "error text-red-600 bg-red-50";
    }
}
makeDraggable(document.getElementById("moveAndRestoreModal"));



let currentUserActivityTiles = [];
function toggleUserActivityTool(show) {
    const modal = document.getElementById("userActivityModal");
    if (show) {
        modal.classList.remove("hidden");
        setTimeout(() => {
            modal.classList.remove("opacity-0", "scale-95");
        }, 10);
    } else {
        modal.classList.add("opacity-0", "scale-95");
        setTimeout(() => {
            modal.classList.add("hidden");
        }, 150); // Match transition duration
    }
}

// Main function to call the /GetUserActivityTiles endpoint
async function fetchUserActivity() {
    const resultBox = document.getElementById("userActivityResultBox");
    const targetUserIdInput = document.getElementById("activityUserIdInput");
    const targetUserId = parseInt(targetUserIdInput.value, 10);

    // --- Client-side validation ---
    if (!targetUserId || targetUserId <= 0) {
        resultBox.innerHTML = `<span class="text-red-600 font-mono">Error: Invalid Target User ID.</span>`;
        return;
    }

    // --- Get global moderator credentials ---
    // Assumes tokenUser and userID are globally available, like in your example
    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        resultBox.innerHTML = `<span class="text-red-600 font-mono">Error: You must be logged in as a moderator.</span>`;
        return;
    }

    resultBox.innerHTML = `<span class="text-gray-500">Fetching activity for User ${targetUserId}...</span>`;

    // --- Prepare Form Data ---
    // This endpoint expects 'application/x-www-form-urlencoded' (form data)
    const formData = new FormData();
    formData.append("token", token);
    formData.append("moderatorId", moderatorId);
    formData.append("userId", targetUserId);

    try {
        // Assume 'url' is a global variable pointing to your API base
        const response = await fetch(url + "/GetUserActivityTiles", {
            method: "POST",
            body: formData
            // Note: 'Content-Type' is set automatically by fetch() when using FormData
        });

        if (!response.ok) {
            const errorText = await response.text();
            resultBox.innerHTML = `<span class="text-red-600 font-mono">Error ${response.status}: ${errorText}</span>`;
            return;
        }

        // --- Success: Parse and display the tile list ---
        const tileData = await response.json(); // This will be an array of arrays
        currentUserActivityTiles = tileData;

        if (tileData.length === 0) {
            resultBox.innerHTML = `<span class="text-gray-600">No activity found for User ${targetUserId}.</span>`;
            return;
        }

        // Clear the result box for the new list
        resultBox.innerHTML = "";

        // Loop through the results and build the list
        for (const tile of tileData) {
            // tile = [TileX, TileY, PixelCount, MostRecentTimestamp]
            const tileX = tile[0];
            const tileY = tile[1];
            const pixelCount = tile[2];
            // Assume timestamp is in milliseconds (if it's seconds, multiply by 1000)
            //const lastModified = new Date(tile[3]).toLocaleString();
            const lastModified = new Date(tile[3] * 1000).toLocaleString();

            const tileElement = document.createElement("div");
            tileElement.className = "p-2 border-b border-gray-200 flex justify-between items-center text-sm";

            // Tile Info Text
            const infoSpan = document.createElement("span");
            infoSpan.className = "font-mono";
            infoSpan.innerHTML = `(${tileX}, ${tileY})<br>
                                  <span class="text-xs text-gray-600">${pixelCount} px | ${lastModified}</span>`;

            // "Go" Button
            const goButton = document.createElement("button");
            goButton.innerText = "Go";
            goButton.className = "px-3 py-1 bg-blue-500 text-white rounded-md shadow hover:bg-blue-600 transition text-xs";

            // IMPORTANT: Use a function wrapper in onclick to pass the values
            goButton.onclick = function () {
                goToGridLocation(tileX, tileY);
            };

            tileElement.appendChild(infoSpan);
            tileElement.appendChild(goButton);
            resultBox.appendChild(tileElement);
        }

    } catch (err) {
        resultBox.innerHTML = `<span class="text-red-600 font-mono">Request failed: ${err.message}</span>`;
    }
}

makeDraggable(document.getElementById("userActivityModal"));

async function goToNearestUserPixel() {
    const targetUserIdInput = document.getElementById("activityUserIdInput");
    const targetUserId = parseInt(targetUserIdInput.value, 10);

    if (!targetUserId || currentUserActivityTiles.length === 0) {
        showAlert("Info", "Please fetch user activity first.");
        return;
    }

    // A. Get current map center in Grid Coordinates
    const centerLngLat = map.getCenter();
    const centerMerc = turf.toMercator([centerLngLat.lng, centerLngLat.lat]);

    if (typeof gridSize === 'undefined') {
        console.error("GridSize undefined");
        return;
    }

    const currentGridX = centerMerc[0] / gridSize;
    const currentGridY = centerMerc[1] / gridSize;

    // B. Sort tiles by distance to current view
    const sortedTiles = [...currentUserActivityTiles].sort((a, b) => {
        const distA = Math.hypot(a[0] - currentGridX, a[1] - currentGridY);
        const distB = Math.hypot(b[0] - currentGridX, b[1] - currentGridY);
        return distA - distB;
    });

    // C. Process the closest tile
    const closestTile = sortedTiles[0];
    const tileX = closestTile[0];
    const tileY = closestTile[1];
    const tileKey = `${tileX},${tileY}`;

    // Check if we have this tile's image data in memory
    const cachedEntry = tileImageCache.get(tileKey);

    if (cachedEntry && cachedEntry.userBitmap) {
        // --- CASE 1: Tile is loaded. Scan for exact pixel. ---
        console.log(`Scanning loaded tile ${tileKey} for User ${targetUserId}...`);

        const exactLocation = await scanBitmapForUser(cachedEntry.userBitmap, tileX, tileY, targetUserId);

        if (exactLocation) {
            console.log(`Found exact pixel at ${exactLocation.x}, ${exactLocation.y}`);

            // SUCCESS: Just navigate. No inspection/clicking.
            goToGridLocation(exactLocation.x, exactLocation.y);

        } else {
            // FAILURE: Bitmap exists, but pixel matching UserID was not found (Sync issue?)
            console.warn("User data mismatch: API said user is here, but pixel not found in bitmap.");
            showAlert("Info", `No active pixels found for User ${targetUserId} in the nearest tile (${tileX}, ${tileY}). The area may have been overwritten.`);
        }

    } else {
        // --- CASE 2: Tile NOT loaded. Do nothing but alert. ---
        console.log(`Tile ${tileKey} not in cache.`);
        showAlert("Info", `Nearest activity is at tile (${tileX}, ${tileY}), but the visual data is not loaded in memory yet. Please move closer to that area to load the tiles.`);
    }
}

// Helper: Move map to center of a tile (Fallback)
function goToTileCenter(tileX, tileY) {
    const TILE_SIZE = (typeof SYNC_TILE_SIZE !== 'undefined') ? SYNC_TILE_SIZE : 1000;
    const halfTile = TILE_SIZE / 2;

    // USE YOUR HELPER
    goToGridLocation(tileX + halfTile, tileY + halfTile);
}

// Helper: Scan a bitmap for a specific UserID
async function scanBitmapForUser(imageBitmap, tileOriginX, tileOriginY, targetUserId) {
    // 1. Create an offscreen canvas to read data
    const canvas = document.createElement('canvas');
    canvas.width = imageBitmap.width;
    canvas.height = imageBitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // 2. Draw the bitmap
    ctx.drawImage(imageBitmap, 0, 0);

    // 3. Get Pixel Data
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    // 4. Calculate Target RGB from UserID
    // UserID is encoded as (R << 16) | (G << 8) | B
    const tR = (targetUserId >> 16) & 0xFF;
    const tG = (targetUserId >> 8) & 0xFF;
    const tB = targetUserId & 0xFF;

    // 5. Iterate pixels
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        // Check if pixel is active (Alpha > 0) AND matches UserID
        if (a > 0 && r === tR && g === tG && b === tB) {

            // Found a matching pixel!
            const pixelIndex = i / 4;
            const localX = pixelIndex % canvas.width;
            const localY = Math.floor(pixelIndex / canvas.width);

            // Return Global Grid Coordinates
            return {
                x: tileOriginX + localX,
                y: tileOriginY + localY
            };
        }
    }

    return null; // Not found
}

async function getNewUsers(amount, from) {
    // Try to find the result box, otherwise fallback to console logging
    const resultBox = document.getElementById("newUsersResultBox");

    if (resultBox) {
        resultBox.textContent = "Fetching new users...";
        resultBox.className = "result-processing";
    } else {
        console.log("Fetching new users...");
    }

    const token = tokenUser;
    const moderatorId = userID;

    if (!token || !moderatorId) {
        const msg = "Error: You must be logged in as a moderator to use this tool.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    if (!amount) {
        const msg = "Error: You must provide an amount.";
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
        return;
    }

    // The backend expects a JSON payload matching the C# TryGetProperty keys
    const requestBody = {
        moderatorId: parseInt(moderatorId, 10),
        token: token,
        amount: parseInt(amount, 10)
    };

    // Only attach 'from' if it was actually provided in the function call
    if (from !== undefined && from !== null) {
        requestBody.from = parseInt(from, 10);
    }

    try {
        // Assuming your routing maps directly to the C# method name
        const response = await fetch(url + "/GetNewUsersWithHistory", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(requestBody)
        });

        const responseText = await response.text();

        if (!response.ok) {
            const msg = `Error ${response.status}: ${responseText}`;
            if (resultBox) {
                resultBox.textContent = msg;
                resultBox.className = "error";
            } else { console.error(msg); }
        } else {
            const data = JSON.parse(responseText);
            if (resultBox) {
                // Formatting the output so it's readable in the DOM
                resultBox.textContent = JSON.stringify(data, null, 2);
                resultBox.className = "success";
            } else { console.log("Success:", data); }

            return data;
        }
    } catch (err) {
        const msg = "Request failed: " + err.message;
        if (resultBox) {
            resultBox.textContent = msg;
            resultBox.className = "error";
        } else { console.error(msg); }
    }
}
async function logNewUsersToConsole(amount, from) {
    console.log(`Starting fetch for ${amount} users...`);

    // Call the original function to do the heavy lifting
    const data = await getNewUsers(amount, from);

    // Guard clause in case the fetch failed or returned nothing
    if (!data || !data.users || data.users.length === 0) {
        console.log("No user data was returned to build the message.");
        return;
    }

    // Build up the message string
    let consoleMessage = `=== Fetched ${data.count} Users ===\n\n`;

    data.users.forEach(user => {
        // 1. Current User Info
        consoleMessage += `[ID: ${user.id}] ${user.name}\n`;
        consoleMessage += `  Current Socials: Discord: ${user.discordUser || 'None'} | Reddit: ${user.redditUser || 'None'} | X: ${user.xUser || 'None'}\n`;

        // 2. User History
        if (user.history && user.history.length > 0) {
            consoleMessage += `  History (${user.history.length} previous records):\n`;

            user.history.forEach((hist, index) => {
                // Convert the Unix timestamp (seconds) back to a readable local date
                const dateString = new Date(hist.changedAt * 1000).toLocaleString();

                consoleMessage += `    ${index + 1}. [${dateString}] Name: ${hist.name || 'None'} | Discord: ${hist.discordUser || 'None'} | Reddit: ${hist.redditUser || 'None'} | X: ${hist.xUser || 'None'}\n`;
            });
        } else {
            consoleMessage += `  History: No previous changes logged.\n`;
        }

        consoleMessage += `--------------------------------------------------\n`;
    });

    // Output the massive, formatted string to the console
    console.log(consoleMessage);
}



let newUsersList = [];
let currentNewUsersFromId = null;
let newUsersPageHistory = [];
const NEW_USERS_PER_PAGE = 50;
async function openNewUsersList(fromId = null) {
    // 1. Fetch the data using the function we built earlier
    const data = await getNewUsers(NEW_USERS_PER_PAGE, fromId);

    if (!data || !data.users) return;

    // 2. Update state
    newUsersList = data.users;
    currentNewUsersFromId = fromId;

    // 3. Get container and clear it
    const listContainer = document.getElementById("newUsersListContainer");
    listContainer.innerHTML = "";

    if (newUsersList.length === 0) {
        listContainer.innerHTML = `<p class="text-center text-gray-500 p-4">No new users found.</p>`;
    } else {
        // 4. Populate the list
        newUsersList.forEach((user) => {
            const userElement = document.createElement("div");
            userElement.className = "flex flex-col md:grid md:grid-cols-5 gap-4 p-4 border-b border-gray-200 last:border-b-0 md:items-center md:hover:bg-gray-50";

            // Process History into a tooltip/expandable block if it exists
            let historyHtml = "";
            if (user.history && user.history.length > 0) {
                historyHtml = `<div class="mt-2 text-xs text-gray-500 border-t border-gray-100 pt-2 col-span-5 hidden" id="history-${user.id}">
                    <p class="font-semibold mb-1">Previous Name/Social History:</p>`;

                user.history.forEach((h, i) => {
                    const dateStr = new Date(h.changedAt * 1000).toLocaleString();
                    historyHtml += `
                        <div class="ml-2 mb-1">
                            <span class="text-gray-400">[${dateStr}]</span> 
                            Name: <b>${h.name || 'N/A'}</b> | 
                            Discord: ${h.discordUser || 'N/A'} | 
                            Reddit: ${h.redditUser || 'N/A'} | 
                            X: ${h.xUser || 'N/A'}
                        </div>`;
                });
                historyHtml += `</div>`;
            }

            // A button to toggle history if it exists
            const historyToggleBtn = user.history && user.history.length > 0
                ? `<button onclick="document.getElementById('history-${user.id}').classList.toggle('hidden')" class="ml-2 text-blue-500 text-xs hover:underline">(History: ${user.history.length})</button>`
                : "";

            userElement.innerHTML = `
                <div class="md:hidden text-sm font-semibold text-gray-500 uppercase">User Info</div>
                
                <div class="font-mono text-gray-900 col-span-1">
                    ${user.id}
                </div>
                <div class="font-semibold text-blue-600 col-span-1 truncate" title="${user.name}">
                    ${user.name} ${historyToggleBtn}
                </div>
                
                <div class="text-gray-700 col-span-1 md:text-center truncate">
                    <span class="md:hidden font-semibold text-xs text-gray-400">Discord: </span>
                    ${user.discordUser || '<span class="text-gray-400 italic">None</span>'}
                </div>
                <div class="text-gray-700 col-span-1 md:text-center truncate">
                    <span class="md:hidden font-semibold text-xs text-gray-400">Reddit: </span>
                    ${user.redditUser || '<span class="text-gray-400 italic">None</span>'}
                </div>
                <div class="text-gray-700 col-span-1 md:text-center truncate">
                    <span class="md:hidden font-semibold text-xs text-gray-400">X: </span>
                    ${user.xUser || '<span class="text-gray-400 italic">None</span>'}
                </div>
                ${historyHtml}
            `;
            listContainer.appendChild(userElement);
        });
    }

    // 5. Update Pagination Controls
    updateNewUsersPagination(newUsersList.length);

    // 6. Show Modal
    document.getElementById('newUsersListModal').classList.remove('hidden');
}
function nextNewUsersPage() {
    // If we have users, the 'fromId' for the NEXT page is the ID of the very last user in the list minus 1.
    // (Because our backend is "WHERE ID <= @FromId", we need to go strictly lower than the lowest we currently see).
    if (newUsersList.length > 0) {
        // Save current fromId to history stack before moving forward
        newUsersPageHistory.push(currentNewUsersFromId);

        const lowestIdInCurrentView = newUsersList[newUsersList.length - 1].id;
        const nextFromId = lowestIdInCurrentView - 1;
        openNewUsersList(nextFromId);
    }
}
function prevNewUsersPage() {
    // Pop the last "from" ID from our history stack
    if (newUsersPageHistory.length > 0) {
        const previousFromId = newUsersPageHistory.pop();
        openNewUsersList(previousFromId);
    }
}
function updateNewUsersPagination(usersFetchedCount) {
    const paginationContainer = document.getElementById("newUsersPagination");

    const isFirstPage = (newUsersPageHistory.length === 0);
    // If we asked for 50 and got 49 (or 0), we've hit the end of the database.
    const isLastPage = (usersFetchedCount < NEW_USERS_PER_PAGE);

    // Render the pagination controls
    paginationContainer.innerHTML = `
        <div>
            <span class="text-sm text-gray-700">
                ${usersFetchedCount > 0 ? `Showing ${usersFetchedCount} users` : 'No users found'}
            </span>
        </div>

        <div class="inline-flex -space-x-px rounded-md shadow-sm">
            <button onclick="prevNewUsersPage()" 
                    class="relative inline-flex items-center rounded-l-md px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 cursor-pointer focus:z-10
                           ${isFirstPage ? 'opacity-50 cursor-not-allowed' : ''}"
                    ${isFirstPage ? 'disabled' : ''}>
                Previous
            </button>
            <button onclick="nextNewUsersPage()" 
                    class="relative inline-flex items-center rounded-r-md px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 cursor-pointer focus:z-10
                           ${isLastPage ? 'opacity-50 cursor-not-allowed' : ''}"
                    ${isLastPage ? 'disabled' : ''}>
                Older
            </button>
        </div>
    `;
}
makeDraggable(document.getElementById("newUsersListModal"));



async function submitModMailToUser() {
    const targetUserIdStr = document.getElementById('modToUserIdInput').value.trim();
    const title = document.getElementById('modToUserTitle').value.trim();
    const msg = document.getElementById('modToUserMessage').value.trim();
    const resultBox = document.getElementById('modMailUserResultBox');

    if (!targetUserIdStr || !title || !msg) {
        resultBox.textContent = "Error: Please fill in the User ID, title, and message.";
        resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-red-200 bg-red-50 text-red-700";
        return;
    }

    resultBox.textContent = "Creating chat...";
    resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-gray-200 bg-gray-50 text-gray-700";

    try {
        const response = await fetch(url + "/CreateModmaiChat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                userId: parseInt(userID, 10),
                token: tokenUser,
                title: title,
                initialmessage: msg,
                targetUserId: parseInt(targetUserIdStr, 10)
            })
        });

        if (response.ok) {
            const data = await response.json();
            if (data.Success) {
                // Clear the form
                document.getElementById('modToUserIdInput').value = '';
                document.getElementById('modToUserTitle').value = '';
                document.getElementById('modToUserMessage').value = '';

                resultBox.textContent = "Success! Chat created (ID: " + data.ChatId + ").";
                resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-green-200 bg-green-50 text-green-700";

                await fetchModMailChats();

                // Close modal and open the chat
                //toggleModMailUserModal(false);
                //if (data.ChatId) {
                //    openModMailChat(data.ChatId, title, false);
                //} else {
                //    switchModMailView('modMailOverview');
                //}
            } else {
                resultBox.textContent = "Failed: " + data.Error;
                resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-red-200 bg-red-50 text-red-700";
            }
        } else {
            resultBox.textContent = "Server error: " + response.status;
            resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-red-200 bg-red-50 text-red-700";
        }
    } catch (err) {
        console.error("Error creating chat with user:", err);
        resultBox.textContent = "Network error occurred.";
        resultBox.className = "mt-1 p-3 border rounded-md min-h-[60px] whitespace-pre-wrap word-wrap break-word font-mono text-sm border-red-200 bg-red-50 text-red-700";
    }
}
function toggleModMailUserModal(show) {
    const modal = document.getElementById('openModMailUserModal');
    if (show) {
        modal.classList.remove('hidden');
        // Slight delay to allow display:block to apply before animating opacity/scale
        setTimeout(() => {
            modal.classList.remove('opacity-0', 'scale-95');
            modal.classList.add('opacity-100', 'scale-100');
        }, 10);
    } else {
        modal.classList.remove('opacity-100', 'scale-100');
        modal.classList.add('opacity-0', 'scale-95');
        setTimeout(() => {
            modal.classList.add('hidden');
        }, 150); // Matches the duration-150 class
    }
}
makeDraggable(document.getElementById("openModMailUserModal"));
