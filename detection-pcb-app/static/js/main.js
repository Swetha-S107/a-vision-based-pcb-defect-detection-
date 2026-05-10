// Main Dashboard JavaScript - PCB Vision
let currentSection = 'home';
let uploadedImage = null;
let detectionResults = null;
let currentUser = null;
let historyItems = [];
let uploadedFilename = null;
let cameraStream = null;

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
});

async function initializeApp() {
    try {
        // Initialize sections
        showSection('home');

        // Initialize file upload
        initializeFileUpload();

        // Load initial data
        await loadHistory();
        await loadAnalytics();
        await loadSettings();

        // Setup history search
        const historySearch = document.getElementById('history-search');
        if (historySearch) {
            historySearch.addEventListener('input', (e) => filterHistory(e.target.value));
        }

        // Setup settings form
        const settingsForm = document.getElementById('settings-form');
        if (settingsForm) {
            settingsForm.addEventListener('submit', handleSettingsSubmit);
        }

        // Setup sensitivity slider
        const sensitivitySlider = document.getElementById('sensitivity');
        if (sensitivitySlider) {
            sensitivitySlider.addEventListener('input', (e) => {
                const valueEl = document.getElementById('sensitivity-value');
                if (valueEl) valueEl.textContent = e.target.value;
            });
        }

        console.log('App initialized successfully');
    } catch (error) {
        console.error('Initialization error:', error);
        showToast('Initialization Error', 'Failed to initialize app', 'error');
    }
}

// ============================================================================
// SECTION NAVIGATION
// ============================================================================

function showSection(sectionName) {
    try {
        // Hide all sections
        const allSections = document.querySelectorAll('.section');
        allSections.forEach(section => {
            section.style.display = 'none';
            section.classList.remove('active');
        });

        // Show selected section
        const targetSection = document.getElementById(`${sectionName}-section`);
        if (targetSection) {
            targetSection.style.display = 'block';
            targetSection.classList.add('active');
        } else {
            console.warn(`Section not found: ${sectionName}-section`);
            return;
        }

        // Update navigation active state
        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.remove('active');
        });

        currentSection = sectionName;
    } catch (error) {
        console.error('Error showing section:', error);
    }
}

function handleNavClick(event, sectionName) {
    event.preventDefault();
    showSection(sectionName);

    // Update nav link active state
    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.remove('active');
    });
    event.currentTarget.classList.add('active');
}

// ============================================================================
// FILE UPLOAD
// ============================================================================

function initializeFileUpload() {
    const uploadArea = document.getElementById('upload-area');
    const fileInput = document.getElementById('file-input');
    const fileBrowseBtn = document.getElementById('file-browse-btn');
    const cameraTriggerBtn = document.getElementById('camera-trigger-btn');
    const analyzeBtn = document.getElementById('analyze-btn');
    const closePreviewBtn = document.getElementById('close-preview-btn');

    if (!uploadArea || !fileInput) {
        console.warn('Upload elements not found');
        return;
    }

    // Browse button click
    if (fileBrowseBtn) {
        fileBrowseBtn.addEventListener('click', (e) => {
            e.preventDefault();
            fileInput.click();
        });
    }

    // Drag and drop
    uploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadArea.classList.add('dragover');
    });

    uploadArea.addEventListener('dragleave', () => {
        uploadArea.classList.remove('dragover');
    });

    uploadArea.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadArea.classList.remove('dragover');
        const files = e.dataTransfer.files;
        if (files.length > 0) {
            handleFileSelect(files[0]);
        }
    });

    // Click on upload area
    uploadArea.addEventListener('click', (e) => {
        if (e.target === uploadArea || uploadArea.contains(e.target)) {
            if (e.target !== fileBrowseBtn && !e.target.closest('.upload-btn-primary')) {
                fileInput.click();
            }
        }
    });

    // File input change
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFileSelect(e.target.files[0]);
        }
    });

    // Camera button
    if (cameraTriggerBtn) {
        cameraTriggerBtn.addEventListener('click', (e) => {
            e.preventDefault();
            startCamera();
        });
    }

    // Analyze button
    if (analyzeBtn) {
        analyzeBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (uploadedImage) {
                processImage(uploadedImage);
            }
        });
    }

    // Close preview button
    if (closePreviewBtn) {
        closePreviewBtn.addEventListener('click', (e) => {
            e.preventDefault();
            clearPreview();
        });
    }
}

function handleFileSelect(file) {
    try {
        // Validate file type
        if (!file.type.startsWith('image/')) {
            showToast('Invalid File', 'Please select an image file (JPG, JPEG, or PNG)', 'error');
            return;
        }

        // Validate file size (16MB)
        const MAX_SIZE = 16 * 1024 * 1024;
        if (file.size > MAX_SIZE) {
            showToast('File Too Large', 'Please select an image smaller than 16MB', 'error');
            return;
        }

        // Store file and show preview
        uploadedImage = file;
        displayPreview(file);
        showToast('Success', `Image "${file.name}" selected and ready for analysis`, 'success');
    } catch (error) {
        console.error('File selection error:', error);
        showToast('Error', 'Failed to select file', 'error');
    }
}

function displayPreview(file) {
    try {
        const previewCard = document.getElementById('preview-card');
        const emptyState = document.getElementById('empty-state');
        const previewImage = document.getElementById('preview-image');
        const previewFilename = document.getElementById('preview-filename');
        const previewSize = document.getElementById('preview-size');

        // Hide empty state, show preview
        if (emptyState) emptyState.style.display = 'none';
        if (previewCard) previewCard.style.display = 'block';

        // Set preview image
        if (previewImage) {
            const reader = new FileReader();
            reader.onload = (e) => {
                previewImage.src = e.target.result;
            };
            reader.readAsDataURL(file);
        }

        // Set file info
        if (previewFilename) previewFilename.textContent = file.name;
        if (previewSize) {
            const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
            previewSize.textContent = `${sizeMB} MB`;
        }

        console.log('Preview displayed successfully');
    } catch (error) {
        console.error('Preview display error:', error);
        showToast('Error', 'Failed to display preview', 'error');
    }
}

function clearPreview() {
    try {
        uploadedImage = null;
        detectionResults = null;
        uploadedFilename = null;

        const fileInput = document.getElementById('file-input');
        if (fileInput) fileInput.value = '';

        const previewCard = document.getElementById('preview-card');
        const emptyState = document.getElementById('empty-state');
        const previewImage = document.getElementById('preview-image');

        if (previewCard) previewCard.style.display = 'none';
        if (emptyState) emptyState.style.display = 'block';
        if (previewImage) previewImage.src = '';

        console.log('Preview cleared');
    } catch (error) {
        console.error('Clear preview error:', error);
    }
}

// ============================================================================
// IMAGE PROCESSING
// ============================================================================

async function processImage(file) {
    try {
        showLoading('Uploading image...');

        // Step 1: Upload the file
        const uploadFormData = new FormData();
        uploadFormData.append('file', file);

        const uploadResponse = await fetch('/api/upload', {
            method: 'POST',
            body: uploadFormData
        });

        if (!uploadResponse.ok) {
            throw new Error(`Upload failed: ${uploadResponse.status}`);
        }

        const uploadData = await uploadResponse.json();

        if (!uploadData.success) {
            throw new Error(uploadData.message || 'Upload failed');
        }

        uploadedFilename = uploadData.filename;
        console.log('File uploaded:', uploadedFilename);

        // Step 2: Run prediction
        showLoading('Analyzing image with AI...');

        const predictFormData = new FormData();
        predictFormData.append('file', file);

        const predictResponse = await fetch('/api/predict', {
            method: 'POST',
            body: predictFormData
        });

        if (!predictResponse.ok) {
            throw new Error(`Prediction failed: ${predictResponse.status}`);
        }

        const predictData = await predictResponse.json();

        if (!predictData.success) {
            throw new Error(predictData.message || 'Prediction failed');
        }

        detectionResults = predictData;
        console.log('Prediction completed:', predictData);

        // Step 3: Display results
        displayResults(file, predictData);
        showSection('results');
        showToast('Success', 'Analysis completed successfully!', 'success');

        // Refresh history and analytics
        await loadHistory();
        await loadAnalytics();

    } catch (error) {
        console.error('Image processing error:', error);
        showToast('Processing Error', error.message || 'Failed to process image', 'error');
    } finally {
        hideLoading();
    }
}

// ============================================================================
// RESULTS DISPLAY
// ============================================================================

function displayResults(file, results) {
    try {
        // Display image
        const resultImage = document.getElementById('result-image');
        if (resultImage) {
            resultImage.src = URL.createObjectURL(file);
        }

        // Update status card
        updateStatusCard(results);

        // Update metrics
        updateMetrics(results);

        // Update defect details
        updateDefectDetails(results);

        // Draw bounding boxes
        drawBoundingBoxes(results.boundingBoxes || []);

        console.log('Results displayed successfully');
    } catch (error) {
        console.error('Display results error:', error);
        showToast('Error', 'Failed to display results', 'error');
    }
}

function updateStatusCard(results) {
    try {
        const statusCard = document.getElementById('status-card');
        const statusIcon = document.getElementById('status-icon');
        const statusTitle = document.getElementById('status-title');
        const statusDescription = document.getElementById('status-description');

        if (!statusCard) return;

        statusCard.className = 'status-card';

        if (results.status === 'Normal') {
            statusCard.classList.add('normal');
            if (statusIcon) statusIcon.className = 'fas fa-check-circle';
            if (statusTitle) statusTitle.textContent = 'Normal PCB';
            if (statusDescription) statusDescription.textContent = 'No defects detected in this PCB';
        } else if (results.status === 'Defected') {
            statusCard.classList.add('defected');
            if (statusIcon) statusIcon.className = 'fas fa-exclamation-triangle';
            if (statusTitle) statusTitle.textContent = 'Defect Detected';
            if (statusDescription) statusDescription.textContent = `Type: ${results.defectType || 'Unknown'}`;
        } else {
            statusCard.classList.add('invalid');
            if (statusIcon) statusIcon.className = 'fas fa-question-circle';
            if (statusTitle) statusTitle.textContent = 'Invalid Input';
            if (statusDescription) statusDescription.textContent = 'Unable to detect PCB in image';
        }
    } catch (error) {
        console.error('Update status card error:', error);
    }
}

function updateMetrics(results) {
    try {
        const confidenceEl = document.getElementById('confidence');
        const normalEl = document.getElementById('normal-percentage');
        const defectedEl = document.getElementById('defected-percentage');

        if (confidenceEl) confidenceEl.textContent = `${Math.round(results.confidence || 0)}%`;
        if (normalEl) normalEl.textContent = `${Math.round(results.normal_percentage || 0)}%`;
        if (defectedEl) defectedEl.textContent = `${Math.round(results.defected_percentage || 0)}%`;
    } catch (error) {
        console.error('Update metrics error:', error);
    }
}

function updateDefectDetails(results) {
    try {
        const defectDetails = document.getElementById('defect-details');
        if (!defectDetails) return;

        if (results.status === 'Defected' && results.defectType) {
            const whatEl = document.getElementById('defect-what');
            const whyEl = document.getElementById('defect-why');
            const impactEl = document.getElementById('defect-impact');
            const solutionEl = document.getElementById('defect-solution');

            if (whatEl) whatEl.textContent = results.explanation_what || 'Unable to determine';
            if (whyEl) whyEl.textContent = results.explanation_why || 'Unable to determine';
            if (impactEl) impactEl.textContent = results.explanation_impact || 'Unable to determine';
            if (solutionEl) solutionEl.textContent = results.suggested_solution || 'Unable to determine';

            defectDetails.style.display = 'block';
        } else {
            defectDetails.style.display = 'none';
        }
    } catch (error) {
        console.error('Update defect details error:', error);
    }
}

function drawBoundingBoxes(boxes) {
    try {
        const container = document.getElementById('bounding-boxes');
        if (!container) return;

        container.innerHTML = '';

        boxes.forEach((box, index) => {
            const boxElement = document.createElement('div');
            boxElement.className = 'bounding-box';
            boxElement.style.left = `${(box.xmin || 0)}%`;
            boxElement.style.top = `${(box.ymin || 0)}%`;
            boxElement.style.width = `${((box.xmax || 0) - (box.xmin || 0))}%`;
            boxElement.style.height = `${((box.ymax || 0) - (box.ymin || 0))}%`;

            // Add label
            const label = document.createElement('div');
            label.className = 'box-label';
            label.textContent = box.label || 'Defect';

            boxElement.appendChild(label);
            container.appendChild(boxElement);
        });

        console.log(`Drawn ${boxes.length} bounding boxes`);
    } catch (error) {
        console.error('Draw bounding boxes error:', error);
    }
}

function resetUpload() {
    clearPreview();
    showSection('upload');
}

// ============================================================================
// HISTORY FILTERING
// ============================================================================

function filterHistory(query) {
    try {
        const normalizedQuery = query.trim().toLowerCase();
        if (!normalizedQuery) {
            displayHistory(historyItems);
            return;
        }

        const filtered = historyItems.filter(item => {
            const status = (item.status || '').toLowerCase();
            const defect = (item.defectType || '').toLowerCase();
            const dateText = new Date(item.created_at || '').toLocaleDateString().toLowerCase();

            return (
                status.includes(normalizedQuery) ||
                defect.includes(normalizedQuery) ||
                dateText.includes(normalizedQuery)
            );
        });

        displayHistory(filtered);
    } catch (error) {
        console.error('Filter history error:', error);
    }
}

// ============================================================================
// HISTORY
// ============================================================================

async function loadHistory() {
    try {
        const response = await fetch('/api/history');

        if (!response.ok) {
            throw new Error(`Failed to load history: ${response.status}`);
        }

        const data = await response.json();
        historyItems = data || [];
        displayHistory(historyItems);
        console.log(`Loaded ${historyItems.length} history items`);
    } catch (error) {
        console.error('Load history error:', error);
        showToast('History Error', 'Failed to load detection history', 'error');
    }
}

function displayHistory(history) {
    try {
        const container = document.getElementById('history-list');
        if (!container) return;

        container.innerHTML = '';

        if (history.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #999; padding: 40px;">No detection history yet</p>';
            return;
        }

        history.forEach(item => {
            const historyItem = document.createElement('div');
            historyItem.className = 'history-item';

            const statusClass = item.status === 'Normal' ? 'normal' : item.status === 'Defected' ? 'defected' : 'invalid';
            const defectType = item.defectType || 'N/A';
            const createdAt = new Date(item.created_at || '').toLocaleString();

            historyItem.innerHTML = `
                <img src="${item.image_url || '/static/placeholder.png'}" alt="PCB" class="history-image" onerror="this.src='/static/placeholder.png'">
                <div class="history-info">
                    <h4>${item.status} Detection</h4>
                    <p>${createdAt}</p>
                    <p>Defect: ${defectType}</p>
                    <p>Confidence: ${Math.round(item.confidence || 0)}%</p>
                </div>
                <div class="history-actions">
                    <div class="history-status ${statusClass}">${item.status}</div>
                    <button class="delete-btn" type="button" onclick="deleteHistoryItem(${item.id})">Delete</button>
                </div>
            `;

            container.appendChild(historyItem);
        });

        console.log(`Displayed ${history.length} history items`);
    } catch (error) {
        console.error('Display history error:', error);
    }
}

async function deleteHistoryItem(historyId) {
    try {
        if (!confirm('Delete this history item? This action cannot be undone.')) {
            return;
        }

        const response = await fetch(`/api/history/${historyId}`, {
            method: 'DELETE'
        });

        if (!response.ok) {
            throw new Error(`Delete failed: ${response.status}`);
        }

        // Remove from local array
        historyItems = historyItems.filter(item => item.id !== historyId);
        displayHistory(historyItems);
        await loadAnalytics();
        showToast('Success', 'History item deleted', 'success');
        console.log('History item deleted:', historyId);
    } catch (error) {
        console.error('Delete history item error:', error);
        showToast('Delete Failed', error.message || 'Could not delete history item', 'error');
    }
}

// ============================================================================
// ANALYTICS
// ============================================================================

// ============================================================================
// ANALYTICS
// ============================================================================

async function loadAnalytics() {
    try {
        const response = await fetch('/api/stats');

        if (!response.ok) {
            throw new Error(`Failed to load stats: ${response.status}`);
        }

        const stats = await response.json();

        // Update summary cards with animations
        animateCounter('total-analyses', stats.total || 0);
        animateCounter('normal-count', stats.normal || 0);
        animateCounter('defected-count', stats.defected || 0);

        // Calculate and display percentages
        const total = stats.total || 0;
        const normalPct = total > 0 ? Math.round((stats.normal / total) * 100) : 0;
        const defectedPct = total > 0 ? Math.round((stats.defected / total) * 100) : 0;
        const successRate = total > 0 ? Math.round((stats.normal / total) * 100) : 0;

        document.getElementById('normal-percentage').textContent = `${normalPct}%`;
        document.getElementById('defected-percentage').textContent = `${defectedPct}%`;
        animateCounter('success-rate', successRate);

        // Create charts
        if (stats.defect_types && stats.defect_types.length > 0) {
            createDefectTypesChart(stats.defect_types);
            hideChartPlaceholder('defect-types');
        } else {
            showChartPlaceholder('defect-types');
        }

        if (stats.monthly_trend && stats.monthly_trend.length > 0) {
            createMonthlyTrendChart(stats.monthly_trend);
            hideChartPlaceholder('monthly-trend');
        } else {
            showChartPlaceholder('monthly-trend');
        }

        // Load recent activity
        loadRecentActivity(stats.recentPredictions || []);

        // Load performance metrics
        loadPerformanceMetrics(stats);

        console.log('Analytics loaded successfully');
    } catch (error) {
        console.error('Load analytics error:', error);
        showToast('Analytics Error', 'Failed to load analytics data', 'error');
    }
}

function createDefectTypesChart(defectTypes) {
    try {
        const ctx = document.getElementById('defect-types-chart');
        if (!ctx) return;

        // Destroy existing chart
        if (window.defectTypesChart) {
            window.defectTypesChart.destroy();
        }

        // Prepare data
        const labels = defectTypes.map(dt => dt.name || 'Unknown');
        const data = defectTypes.map(dt => dt.value || 0);
        const colors = defectTypes.map(dt => dt.color || '#6366f1');

        window.defectTypesChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: colors,
                    borderColor: colors.map(color => color.replace(')', ', 0.8)').replace('rgb', 'rgba')),
                    borderWidth: 2,
                    hoverBorderWidth: 4,
                    hoverBorderColor: colors,
                    hoverOffset: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '60%',
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            padding: 20,
                            usePointStyle: true,
                            font: {
                                size: 12,
                                weight: '500'
                            },
                            generateLabels: function(chart) {
                                const data = chart.data;
                                if (data.labels.length && data.datasets.length) {
                                    return data.labels.map((label, i) => {
                                        const value = data.datasets[0].data[i];
                                        const color = data.datasets[0].backgroundColor[i];
                                        return {
                                            text: `${label}: ${value}`,
                                            fillStyle: color,
                                            strokeStyle: color,
                                            lineWidth: 0,
                                            hidden: false,
                                            index: i
                                        };
                                    });
                                }
                                return [];
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleColor: '#ffffff',
                        bodyColor: '#ffffff',
                        borderColor: 'rgba(255, 255, 255, 0.1)',
                        borderWidth: 1,
                        cornerRadius: 8,
                        displayColors: true,
                        padding: 12,
                        callbacks: {
                            label: function(context) {
                                const label = context.label || '';
                                const value = context.parsed || 0;
                                const total = context.dataset.data.reduce((a, b) => a + b, 0);
                                const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                                return `${label}: ${value} (${percentage}%)`;
                            }
                        }
                    }
                },
                animation: {
                    animateScale: true,
                    animateRotate: true,
                    duration: 2000,
                    easing: 'easeOutQuart'
                }
            }
        });

        console.log('Defect types chart created');
    } catch (error) {
        console.error('Create defect types chart error:', error);
    }
}

function createMonthlyTrendChart(monthlyTrend) {
    try {
        const ctx = document.getElementById('monthly-trend-chart');
        if (!ctx) return;

        // Destroy existing chart
        if (window.monthlyTrendChart) {
            window.monthlyTrendChart.destroy();
        }

        // Prepare data
        const labels = monthlyTrend.map(mt => {
            const [year, month] = mt.month.split('-');
            const date = new Date(year, month - 1);
            return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        });

        const totalData = monthlyTrend.map(mt => mt.count || 0);
        const defectedData = monthlyTrend.map(mt => mt.defected_count || 0);

        window.monthlyTrendChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Total Analyses',
                    data: totalData,
                    borderColor: '#6366f1',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    tension: 0.4,
                    fill: true,
                    pointBackgroundColor: '#6366f1',
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 2,
                    pointRadius: 6,
                    pointHoverRadius: 8
                }, {
                    label: 'Defected PCBs',
                    data: defectedData,
                    borderColor: '#ef4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    tension: 0.4,
                    fill: true,
                    pointBackgroundColor: '#ef4444',
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 2,
                    pointRadius: 6,
                    pointHoverRadius: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    intersect: false,
                    mode: 'index'
                },
                plugins: {
                    legend: {
                        position: 'top',
                        labels: {
                            usePointStyle: true,
                            padding: 20,
                            font: {
                                size: 12,
                                weight: '500'
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        titleColor: '#ffffff',
                        bodyColor: '#ffffff',
                        borderColor: 'rgba(255, 255, 255, 0.1)',
                        borderWidth: 1,
                        cornerRadius: 8,
                        displayColors: true,
                        padding: 12
                    }
                },
                scales: {
                    x: {
                        grid: {
                            display: false
                        },
                        ticks: {
                            font: {
                                size: 11
                            }
                        }
                    },
                    y: {
                        beginAtZero: true,
                        grid: {
                            color: 'rgba(0, 0, 0, 0.05)'
                        },
                        ticks: {
                            font: {
                                size: 11
                            }
                        }
                    }
                },
                elements: {
                    point: {
                        hoverBorderWidth: 3
                    }
                }
            }
        });

        console.log('Monthly trend chart created');
    } catch (error) {
        console.error('Create monthly trend chart error:', error);
    }
}

// ============================================================================
// ANALYTICS HELPERS
// ============================================================================

function animateCounter(elementId, targetValue) {
    try {
        const element = document.getElementById(elementId);
        if (!element) return;

        const startValue = 0;
        const duration = 2000; // 2 seconds
        const startTime = performance.now();

        function updateCounter(currentTime) {
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / duration, 1);

            // Easing function for smooth animation
            const easeOutQuart = 1 - Math.pow(1 - progress, 4);
            const currentValue = Math.floor(startValue + (targetValue - startValue) * easeOutQuart);

            element.textContent = currentValue.toLocaleString();

            if (progress < 1) {
                requestAnimationFrame(updateCounter);
            } else {
                element.textContent = targetValue.toLocaleString();
            }
        }

        requestAnimationFrame(updateCounter);
    } catch (error) {
        console.error('Animate counter error:', error);
        // Fallback to instant update
        const element = document.getElementById(elementId);
        if (element) element.textContent = targetValue.toLocaleString();
    }
}

function showChartPlaceholder(chartType) {
    const placeholder = document.getElementById(`${chartType}-placeholder`);
    const canvas = document.getElementById(`${chartType}-chart`);

    if (placeholder) placeholder.style.display = 'block';
    if (canvas) canvas.style.display = 'none';
}

function hideChartPlaceholder(chartType) {
    const placeholder = document.getElementById(`${chartType}-placeholder`);
    const canvas = document.getElementById(`${chartType}-chart`);

    if (placeholder) placeholder.style.display = 'none';
    if (canvas) canvas.style.display = 'block';
}

function loadRecentActivity(recentPredictions) {
    try {
        const container = document.getElementById('recent-activity');
        if (!container) return;

        if (!recentPredictions || recentPredictions.length === 0) {
            container.innerHTML = `
                <div class="activity-item">
                    <div class="activity-icon">
                        <i class="fas fa-inbox"></i>
                    </div>
                    <div class="activity-content">
                        <p>No recent activity</p>
                        <small>Run some analyses to see activity here</small>
                    </div>
                </div>
            `;
            return;
        }

        container.innerHTML = recentPredictions.slice(0, 5).map(prediction => {
            const status = prediction.status;
            const defectType = prediction.defect_type || 'None';
            const confidence = prediction.confidence || 0;
            const date = new Date(prediction.created_at).toLocaleDateString();

            let icon = 'fa-microchip';
            let bgColor = 'background: linear-gradient(135deg, #6366f1, #8b5cf6)';

            if (status === 'Defected') {
                icon = 'fa-exclamation-triangle';
                bgColor = 'background: linear-gradient(135deg, #ef4444, #f87171)';
            } else if (status === 'Normal') {
                icon = 'fa-check-circle';
                bgColor = 'background: linear-gradient(135deg, #10b981, #34d399)';
            }

            return `
                <div class="activity-item">
                    <div class="activity-icon" style="${bgColor}">
                        <i class="fas ${icon}"></i>
                    </div>
                    <div class="activity-content">
                        <p>${status} PCB detected${defectType !== 'None' ? ` - ${defectType}` : ''}</p>
                        <small>${date} • ${confidence}% confidence</small>
                    </div>
                </div>
            `;
        }).join('');

        console.log('Recent activity loaded');
    } catch (error) {
        console.error('Load recent activity error:', error);
    }
}

function loadPerformanceMetrics(stats) {
    try {
        // Calculate average confidence
        const avgConfidenceEl = document.getElementById('avg-confidence');
        if (avgConfidenceEl) {
            if (stats.total > 0) {
                // This is a simplified calculation - in reality you'd need to fetch all records
                const avgConfidence = stats.accuracy || 85; // Using accuracy as proxy
                avgConfidenceEl.textContent = `${avgConfidence}%`;
            } else {
                avgConfidenceEl.textContent = '--';
            }
        }

        // Detection speed (mock data - would need actual timing data)
        const detectionSpeedEl = document.getElementById('detection-speed');
        if (detectionSpeedEl) {
            detectionSpeedEl.textContent = stats.total > 0 ? '~2.3s' : '--';
        }

        // Most common defect
        const commonDefectEl = document.getElementById('common-defect');
        if (commonDefectEl) {
            if (stats.defect_types && stats.defect_types.length > 0) {
                const mostCommon = stats.defect_types[0];
                commonDefectEl.textContent = mostCommon.name;
            } else {
                commonDefectEl.textContent = '--';
            }
        }

        console.log('Performance metrics loaded');
    } catch (error) {
        console.error('Load performance metrics error:', error);
    }
}

// ============================================================================
// CHART CONTROLS
// ============================================================================

// Initialize chart controls when DOM is ready
document.addEventListener('DOMContentLoaded', function() {
    // Defect types chart toggle
    const defectChartToggles = document.querySelectorAll('#defect-types-chart + .chart-container .chart-toggle');
    defectChartToggles.forEach(toggle => {
        toggle.addEventListener('click', function() {
            const chartType = this.getAttribute('data-chart');
            switchDefectChart(chartType);
        });
    });

    // Monthly trend chart toggle
    const trendChartToggles = document.querySelectorAll('#monthly-trend-chart + .chart-container .chart-toggle');
    trendChartToggles.forEach(toggle => {
        toggle.addEventListener('click', function() {
            const chartType = this.getAttribute('data-chart');
            switchTrendChart(chartType);
        });
    });
});

function switchDefectChart(chartType) {
    try {
        if (!window.defectTypesChart) return;

        // Update toggle buttons
        const toggles = document.querySelectorAll('#defect-types-chart + .chart-container .chart-toggle');
        toggles.forEach(t => t.classList.remove('active'));
        document.querySelector(`[data-chart="${chartType}"]`).classList.add('active');

        // Switch chart type
        window.defectTypesChart.config.type = chartType;
        window.defectTypesChart.update();

        console.log(`Switched defect chart to ${chartType}`);
    } catch (error) {
        console.error('Switch defect chart error:', error);
    }
}

function switchTrendChart(chartType) {
    try {
        if (!window.monthlyTrendChart) return;

        // Update toggle buttons
        const toggles = document.querySelectorAll('#monthly-trend-chart + .chart-container .chart-toggle');
        toggles.forEach(t => t.classList.remove('active'));
        document.querySelector(`[data-chart="${chartType}"]`).classList.add('active');

        // Switch chart type
        if (chartType === 'area') {
            window.monthlyTrendChart.config.type = 'line';
            // Area chart is just line with fill
        } else {
            window.monthlyTrendChart.config.type = chartType;
        }
        window.monthlyTrendChart.update();

        console.log(`Switched trend chart to ${chartType}`);
    } catch (error) {
        console.error('Switch trend chart error:', error);
    }
}

// ============================================================================
// SETTINGS
// ============================================================================

async function loadSettings() {
    try {
        const response = await fetch('/api/settings');

        if (!response.ok) {
            throw new Error(`Failed to load settings: ${response.status}`);
        }

        const settings = await response.json();

        const notificationsEl = document.getElementById('notifications');
        const securityEl = document.getElementById('security');
        const dataManagementEl = document.getElementById('data-management');
        const sensitivityEl = document.getElementById('sensitivity');
        const sensitivityValueEl = document.getElementById('sensitivity-value');
        const modelTypeEl = document.getElementById('model-type');

        if (notificationsEl) notificationsEl.checked = settings.notifications || false;
        if (securityEl) securityEl.checked = settings.security || false;
        if (dataManagementEl) dataManagementEl.checked = settings.data_management || false;
        if (sensitivityEl) sensitivityEl.value = settings.sensitivity || 50;
        if (sensitivityValueEl) sensitivityValueEl.textContent = settings.sensitivity || 50;
        if (modelTypeEl) modelTypeEl.value = settings.model_type || 'gemini-3-flash';

        console.log('Settings loaded');
    } catch (error) {
        console.error('Load settings error:', error);
        showToast('Settings Error', 'Failed to load settings', 'error');
    }
}

async function handleSettingsSubmit(e) {
    try {
        e.preventDefault();

        const settings = {
            notifications: document.getElementById('notifications')?.checked || false,
            security: document.getElementById('security')?.checked || false,
            data_management: document.getElementById('data-management')?.checked || false,
            sensitivity: parseInt(document.getElementById('sensitivity')?.value || 50),
            model_type: document.getElementById('model-type')?.value || 'gemini-3-flash'
        };

        const response = await fetch('/api/settings', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(settings)
        });

        if (!response.ok) {
            throw new Error(`Save settings failed: ${response.status}`);
        }

        const data = await response.json();
        if (data.success) {
            showToast('Success', 'Settings saved successfully', 'success');
            console.log('Settings saved');
        } else {
            throw new Error(data.message || 'Failed to save settings');
        }
    } catch (error) {
        console.error('Save settings error:', error);
        showToast('Error', error.message || 'Failed to save settings', 'error');
    }
}

// ============================================================================
// CAMERA
// ============================================================================

async function startCamera() {
    try {
        const modal = document.getElementById('camera-modal');
        const videoEl = document.getElementById('camera-video');

        if (!modal || !videoEl) {
            console.warn('Camera elements not found');
            return;
        }

        // Get camera stream
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false
        });

        videoEl.srcObject = cameraStream;
        modal.classList.remove('hidden');
        console.log('Camera started');
    } catch (error) {
        console.error('Camera start error:', error);
        showToast('Camera Error', 'Unable to access camera. Please check permissions.', 'error');
    }
}

function closeCamera() {
    try {
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            cameraStream = null;
        }

        const modal = document.getElementById('camera-modal');
        if (modal) {
            modal.classList.add('hidden');
        }

        console.log('Camera closed');
    } catch (error) {
        console.error('Close camera error:', error);
    }
}

function captureImage() {
    try {
        const video = document.getElementById('camera-video');
        const canvas = document.getElementById('camera-canvas');

        if (!video || !canvas) {
            console.warn('Video/canvas elements not found');
            return;
        }

        const context = canvas.getContext('2d');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0);

        canvas.toBlob((blob) => {
            const file = new File([blob], 'camera-capture.jpg', { type: 'image/jpeg' });
            handleFileSelect(file);
            closeCamera();
            console.log('Image captured from camera');
        }, 'image/jpeg', 0.9);
    } catch (error) {
        console.error('Capture image error:', error);
        showToast('Capture Error', 'Failed to capture image', 'error');
    }
}

// ============================================================================
// AUTHENTICATION
// ============================================================================

function logout() {
    try {
        fetch('/logout', { method: 'GET' })
            .then(() => {
                window.location.href = '/login';
            })
            .catch(error => {
                console.error('Logout error:', error);
                window.location.href = '/login';
            });
    } catch (error) {
        console.error('Logout error:', error);
        window.location.href = '/login';
    }
}

// ============================================================================
// UI UTILITIES
// ============================================================================

function showLoading(message = 'Processing...') {
    try {
        let loader = document.getElementById('loading-overlay');
        if (!loader) {
            loader = document.createElement('div');
            loader.id = 'loading-overlay';
            loader.className = 'loading-overlay';
            loader.innerHTML = `
                <div class="loading-spinner">
                    <div class="spinner"></div>
                    <p id="loading-text">${message}</p>
                </div>
            `;
            document.body.appendChild(loader);
        }

        const loadingText = document.getElementById('loading-text');
        if (loadingText) loadingText.textContent = message;

        loader.classList.remove('hidden');
    } catch (error) {
        console.error('Show loading error:', error);
    }
}

function hideLoading() {
    try {
        const loader = document.getElementById('loading-overlay');
        if (loader) {
            loader.classList.add('hidden');
        }
    } catch (error) {
        console.error('Hide loading error:', error);
    }
}

function showToast(title, message, type = 'info') {
    try {
        // Remove existing toast
        const existingToast = document.getElementById('toast-notification');
        if (existingToast) {
            existingToast.remove();
        }

        // Create toast
        const toast = document.createElement('div');
        toast.id = 'toast-notification';
        toast.className = `toast toast-${type}`;

        const icon = type === 'success' ? 'fa-check-circle' :
                     type === 'error' ? 'fa-exclamation-circle' :
                     'fa-info-circle';

        toast.innerHTML = `
            <div class="toast-content">
                <i class="fas ${icon}"></i>
                <div class="toast-text">
                    <strong>${title}</strong>
                    <p>${message}</p>
                </div>
            </div>
            <button class="toast-close" type="button" onclick="this.parentElement.remove()">
                <i class="fas fa-times"></i>
            </button>
        `;

        document.body.appendChild(toast);

        // Auto remove after 5 seconds
        setTimeout(() => {
            if (toast && toast.parentElement) {
                toast.remove();
            }
        }, 5000);

        console.log(`Toast: ${type} - ${title}`);
    } catch (error) {
        console.error('Show toast error:', error);
    }
}

// ============================================================================
// FALLBACK INITIALIZATION
// ============================================================================

// Ensure initialization happens
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}

console.log('PCB Vision Dashboard loaded');