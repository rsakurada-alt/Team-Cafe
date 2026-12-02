/*
 * Direct recipe sharing between Nibble devices.
 *
 * Uses a temporary Flask signaling session to exchange WebRTC
 * connection information. Once connected, the recipe is sent
 * directly between devices through a WebRTC data channel.
 *
 * The sender generates a share code containing the connection
 * address and session token. The receiver enters that code to
 * retrieve the sender's offer, generate an answer, and establish
 * the direct connection.
 */

// --------------------------------------------------
// NIBBLE DIRECT RECIPE SHARING (LAN / WEBRTC)
// --------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
    const shareButton = document.getElementById("share-recipe-btn");
    const shareDialog = document.getElementById("share-recipe-dialog");
    const shareStatus = document.getElementById("share-recipe-status");
    const shareCode = document.getElementById("share-recipe-code");
    const copyShareCodeButton = document.getElementById("copy-share-code-btn");
    const closeShareButton = document.getElementById("close-share-dialog-btn");

    const importCodeButton = document.getElementById("import-with-code-btn");
    const importDialog = document.getElementById("import-share-dialog");
    const importCode = document.getElementById("import-share-code");
    const importStatus = document.getElementById("import-share-status");
    const connectImportButton = document.getElementById("connect-share-import-btn");
    const cancelImportButton = document.getElementById("cancel-share-import-btn");


    // Sender-side connection state.
    // Tracks the WebRTC connection, data channel, session token,
    // polling timer, and connection expiration timer.
    let senderPeer = null;
    let senderChannel = null;
    let senderToken = null;
    let senderPollTimer = null;
    let senderTimeoutTimer = null;
    let senderSent = false;
    // Receiver-side connection state.
    // Tracks the incoming WebRTC connection and prevents multiple
    // simultaneous connection attempts.
    let receiverPeer = null;
    let receiverChannel = null;
    let receiverBusy = false;
    let receiverTimeoutTimer = null;
    let receiverTimedOut = false;

    function encodeAddress(address) {
        return btoa(address);
    }

    function decodeAddress(encodedAddress) {
        return atob(encodedAddress);
    }

    function waitForIceGathering(peer) {
        if (peer.iceGatheringState === "complete") {
            return Promise.resolve();
        }

        return new Promise(resolve => {
            const checkState = () => {
                if (peer.iceGatheringState === "complete") {
                    peer.removeEventListener("icegatheringstatechange", checkState);
                    resolve();
                }
            };
            peer.addEventListener("icegatheringstatechange", checkState);
        });
    }

    async function readJsonResponse(response) {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || `Request failed (${response.status}).`);
        }
        return data;
    }

    function setShareStatus(message) {
        if (shareStatus) shareStatus.textContent = message;
    }

    function setImportStatus(message) {
        if (importStatus) importStatus.textContent = message;
    }
    // Begin the sharing process:
    // 1. Export the selected recipe.
    // 2. Request a temporary signaling session from Flask.
    // 3. Create a WebRTC peer connection and data channel.
    // 4. Generate and upload the connection offer.
    // 5. Generate a share code for the receiver.
    // 6. Wait for the receiver to submit an answer.
    async function startSharing() {
        if (!shareButton || !shareDialog) return;

        shareButton.disabled = true;
        shareDialog.showModal();
        setShareStatus("Creating a temporary share session...");

        try {
            const recipeId = new URLSearchParams(window.location.search).get("id");
            if (!recipeId) throw new Error("Could not determine which recipe to share.");

            const exportResponse = await fetch(`/api/recipes/${recipeId}/export`);
            const recipePackage = await readJsonResponse(exportResponse);

            const sessionResponse = await fetch("/api/share-sessions", {
                method: "POST"
            });
            const session = await readJsonResponse(sessionResponse);
            senderToken = session.token;

            senderPeer = new RTCPeerConnection({ iceServers: [] });
            senderChannel = senderPeer.createDataChannel("nibble-recipe");

            senderChannel.onopen = () => {
                if (senderSent || !senderChannel) return;
                senderSent = true;
                setShareStatus("Connected! Sending recipe...");
                senderChannel.send(JSON.stringify({
                    type: "recipe",
                    payload: recipePackage
                }));
            };
            // Process messages received from the other device, including
            // confirmation that the recipe was successfully imported.
            senderChannel.onmessage = event => {
                try {
                    const message = JSON.parse(event.data);
                    if (message.type === "imported") {
                        setShareStatus("Recipe imported successfully on the receiving device.");
                    }
                } catch (error) {
                    console.warn("Unexpected message from receiver.", error);
                }
            };

            senderPeer.onconnectionstatechange = () => {
                if (senderPeer && ["failed", "disconnected", "closed"].includes(senderPeer.connectionState)) {
                    setShareStatus(`Connection ${senderPeer.connectionState}. You can close this window and try again.`);
                }
            };

            const offer = await senderPeer.createOffer();
            await senderPeer.setLocalDescription(offer);
            setShareStatus("Preparing connection details...");
            await waitForIceGathering(senderPeer);

            const offerResponse = await fetch(
                `/api/share-sessions/${encodeURIComponent(senderToken)}/offer`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(senderPeer.localDescription)
                }
            );
            await readJsonResponse(offerResponse);

            const baseUrl = `http://${session.host}:${session.port}`;
            const encodedAddress = encodeAddress(baseUrl);

            const code = `${encodedAddress}-${senderToken}`;
            shareCode.value = code;
            copyShareCodeButton.disabled = false;
            setShareStatus("Share this code with the receiver. It expires after 60 seconds, so keep this window open.");

            // Give the receiver one minute to begin connecting. Once an answer
            // arrives, the direct WebRTC connection can continue independently.
            senderTimeoutTimer = setTimeout(expireShareSession, 60 * 1000);
            pollForAnswer();
        } catch (error) {
            console.error("Unable to start recipe sharing:", error);
            setShareStatus(error.message);
            shareButton.disabled = false;
        }
    }
    // Repeatedly check the signaling server for the receiver's
    // WebRTC answer. Once received, apply it to complete
    // connection negotiation.
    async function pollForAnswer() {
        if (!senderToken || !senderPeer) return;

        try {
            const response = await fetch(
                `/api/share-sessions/${encodeURIComponent(senderToken)}/answer`
            );
            const answer = await readJsonResponse(response);

            if (answer.waiting) {
                senderPollTimer = setTimeout(pollForAnswer, 800);
                return;
            }

            if (!senderPeer.currentRemoteDescription) {
                if (senderTimeoutTimer) clearTimeout(senderTimeoutTimer);
                senderTimeoutTimer = null;
                await senderPeer.setRemoteDescription(answer);
                setShareStatus("Receiver found. Establishing direct connection...");
            }
        } catch (error) {
            console.error("Waiting for receiver:", error);
            setShareStatus(error.message);
        }
    }
    // Clean up an unused sharing session when no receiver
    // connects before the connection setup timeout expires.
    async function expireShareSession() {
        if (senderPollTimer) clearTimeout(senderPollTimer);
        senderPollTimer = null;
        senderTimeoutTimer = null;

        if (senderPeer) senderPeer.close();
        senderPeer = null;
        senderChannel = null;
        senderSent = false;

        if (senderToken) {
            fetch(`/api/share-sessions/${encodeURIComponent(senderToken)}`, {
                method: "DELETE"
            }).catch(() => {});
        }
        senderToken = null;
        shareCode.value = "";
        copyShareCodeButton.disabled = true;
        setShareStatus("No one connected within 60 seconds. This code has expired. Close this window and share the recipe again to create a new code.");
    }
    // End the sharing process and release connection resources,
    // timers, and the temporary signaling session.
    async function stopSharing() {
        if (senderPollTimer) clearTimeout(senderPollTimer);
        if (senderTimeoutTimer) clearTimeout(senderTimeoutTimer);
        senderPollTimer = null;
        senderTimeoutTimer = null;

        if (senderPeer) senderPeer.close();
        senderPeer = null;
        senderChannel = null;
        senderSent = false;

        if (senderToken) {
            fetch(`/api/share-sessions/${encodeURIComponent(senderToken)}`, {
                method: "DELETE"
            }).catch(() => {});
        }
        senderToken = null;
        shareCode.value = "";
        copyShareCodeButton.disabled = true;
        shareButton.disabled = false;
        if (shareDialog.open) shareDialog.close();
    }
    // Display a dialog allowing the receiver to rename an incoming
    // recipe when a recipe with the same name already exists.
    function askForDuplicateName(existingName) {
        const dialog = document.getElementById("import-duplicate-dialog");
        const message = document.getElementById("import-duplicate-message");
        const nameInput = document.getElementById("import-new-name");
        const confirmButton = document.getElementById("confirm-import-btn");
        const cancelButton = document.getElementById("cancel-import-btn");

        if (!dialog || !message || !nameInput || !confirmButton || !cancelButton) {
            return Promise.resolve({ choice: "cancel" });
        }

        return new Promise(resolve => {
            message.textContent =
                `A recipe named "${existingName}" already exists. ` +
                "Enter a different name for the incoming recipe, or cancel.";
            nameInput.value = `${existingName} (Imported)`;

            confirmButton.onclick = () => {
                const newName = nameInput.value.trim();
                if (!newName) {
                    alert("Please enter a recipe name.");
                    return;
                }
                dialog.close();
                resolve({ choice: "rename", newName });
            };

            cancelButton.onclick = () => {
                dialog.close();
                resolve({ choice: "cancel" });
            };

            dialog.showModal();
        });
    }
    // Validate the received recipe package and submit it to the
    // backend. If a duplicate is detected, request a new name
    // and retry the import.
    async function importReceivedRecipe(recipePackage) {
        if (
            !recipePackage ||
            recipePackage.format !== "nibble-recipe" ||
            recipePackage.version !== 1 ||
            !recipePackage.recipe
        ) {
            throw new Error("The sender provided an invalid Nibble recipe.");
        }

        const recipeData = recipePackage.recipe;

        while (true) {
            const response = await fetch("/api/recipes/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    format: "nibble-recipe",
                    version: 1,
                    recipe: recipeData
                })
            });
            const result = await response.json().catch(() => ({}));

            if (response.ok) {
                if (receiverChannel && receiverChannel.readyState === "open") {
                    receiverChannel.send(JSON.stringify({ type: "imported" }));
                }
                setImportStatus("Recipe imported! Opening it now...");
                alert("Recipe imported successfully!");
                window.location.href = `recipe.html?id=${result.id ?? result.RecipeID}`;
                return;
            }

            if (response.status === 409) {
                const choice = await askForDuplicateName(
                    result.duplicateName || recipeData.recipeName
                );
                if (choice.choice === "cancel") {
                    setImportStatus("Import cancelled.");
                    return;
                }
                recipeData.recipeName = choice.newName;
                continue;
            }

            throw new Error(result.error || "Unable to import the received recipe.");
        }
    }
    // Release the receiver's WebRTC connection and clear its timeout.
    function cleanupReceiver() {
        if (receiverTimeoutTimer) clearTimeout(receiverTimeoutTimer);
        receiverTimeoutTimer = null;

        if (receiverPeer) receiverPeer.close();
        receiverPeer = null;
        receiverChannel = null;
    }
    // Handle failed or stalled connection attempts by cleaning up
    // the receiver connection and displaying an error message.
    function receiverTimeout() {
        receiverTimedOut = true;
        cleanupReceiver();
        receiverBusy = false;
        if (connectImportButton) connectImportButton.disabled = false;
        setImportStatus("Couldn't receive the recipe. Please try again.");

        // Briefly show the message, then close the import window.
        setTimeout(() => {
            if (importDialog && importDialog.open) importDialog.close();
            setImportStatus("");
            if (importCode) importCode.value = "";
        }, 1800);
    }
    // Establish a direct connection to the sender using the
    // supplied share code:
    // 1. Decode the sender's address and extract the session token.
    // 2. Retrieve the sender's WebRTC offer.
    // 3. Create the receiver's peer connection.
    // 4. Generate and submit the WebRTC answer.
    // 5. Wait for the recipe through the data channel.
    // 6. Import the received recipe.
    async function connectUsingCode() {
        if (receiverBusy) return;

        receiverBusy = true;
        receiverTimedOut = false;
        connectImportButton.disabled = true;
        setImportStatus("Connecting to the sender...");

        // The timeout covers connection setup and waiting for the recipe.
        receiverTimeoutTimer = setTimeout(receiverTimeout, 60 * 1000);

        try {
            const code = importCode.value.trim();
            const separatorIndex = code.indexOf("-");

            if (separatorIndex <= 0 || separatorIndex === code.length - 1) {
                throw new Error("That share code does not look valid.");
            }

            const encodedAddress = code.substring(0, separatorIndex);
            const token = code.substring(separatorIndex + 1);

            let baseUrl;

            try {
                baseUrl = decodeAddress(encodedAddress).replace(/\/+$/, "");
            } catch (error) {
                throw new Error("The address in this share code could not be decoded.");
            }

            if (!/^https?:\/\/[a-zA-Z0-9.:[\]-]+:\d+$/.test(baseUrl)) {
                throw new Error("The address in this share code is invalid.");
}

            const offerResponse = await fetch(
                `${baseUrl}/api/share-sessions/${encodeURIComponent(token)}/offer`
            );
            if (receiverTimedOut) return;
            const offer = await readJsonResponse(offerResponse);

            receiverPeer = new RTCPeerConnection({ iceServers: [] });
            receiverPeer.onconnectionstatechange = () => {
                if (receiverPeer && receiverPeer.connectionState === "failed" && !receiverTimedOut) {
                    receiverTimeout();
                }
            };

            receiverPeer.ondatachannel = event => {
                receiverChannel = event.channel;
                receiverChannel.onopen = () => {
                    setImportStatus("Connected! Waiting for the recipe...");
                };
                // Receive the recipe package through the WebRTC data channel,
                // validate the incoming message, and start the import process.
                receiverChannel.onmessage = async messageEvent => {
                    try {
                        const message = JSON.parse(messageEvent.data);
                        if (message.type !== "recipe") {
                            throw new Error("The sender sent an unknown message.");
                        }

                        // A recipe has arrived, so the connection timeout must
                        // no longer interrupt duplicate-name handling/import.
                        if (receiverTimeoutTimer) clearTimeout(receiverTimeoutTimer);
                        receiverTimeoutTimer = null;
                        setImportStatus("Recipe received. Importing...");
                        await importReceivedRecipe(message.payload);
                    } catch (error) {
                        console.error("Recipe transfer failed:", error);
                        setImportStatus(error.message);
                        alert(error.message);
                    }
                };
            };

            await receiverPeer.setRemoteDescription(offer);
            if (receiverTimedOut) return;
            const answer = await receiverPeer.createAnswer();
            await receiverPeer.setLocalDescription(answer);
            await waitForIceGathering(receiverPeer);
            if (receiverTimedOut) return;

            const answerResponse = await fetch(
                `${baseUrl}/api/share-sessions/${encodeURIComponent(token)}/answer`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(receiverPeer.localDescription)
                }
            );
            if (receiverTimedOut) return;
            await readJsonResponse(answerResponse);
            setImportStatus("Connection details sent. Waiting for the sender...");
        } catch (error) {
            if (receiverTimedOut) return;
            console.error("Unable to connect for recipe import:", error);
            setImportStatus(error.message);
            cleanupReceiver();
        } finally {
            if (!receiverTimedOut) {
                receiverBusy = false;
                connectImportButton.disabled = false;
            }
        }
    }

    if (shareDialog) {
        shareDialog.addEventListener("cancel", event => {
            event.preventDefault();
            stopSharing();
        });
    }

    if (shareButton) shareButton.addEventListener("click", startSharing);
    if (closeShareButton) closeShareButton.addEventListener("click", stopSharing);

    if (copyShareCodeButton) {
        copyShareCodeButton.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(shareCode.value);
                setShareStatus("Code copied. It expires after 60 seconds, so keep this window open while the receiver connects.");
            } catch (error) {
                shareCode.focus();
                shareCode.select();
                setShareStatus("Copy was blocked by the browser. Select and copy the code manually.");
            }
        });
    }

    if (importCodeButton) {
        importCodeButton.addEventListener("click", () => {
            importDialog.showModal();
            importCode.focus();
        });
    }

    if (cancelImportButton) {
        cancelImportButton.addEventListener("click", () => {
            receiverTimedOut = false;
            cleanupReceiver();
            receiverBusy = false;
            connectImportButton.disabled = false;
            importDialog.close();
            setImportStatus("");
            importCode.value = "";
        });
    }

    if (connectImportButton) {
        connectImportButton.addEventListener("click", connectUsingCode);
    }
});
