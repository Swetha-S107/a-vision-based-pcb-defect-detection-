from flask import Flask, request, jsonify, render_template, redirect, url_for, session, send_from_directory
from flask_cors import CORS
from functools import wraps
from uuid import uuid4
from werkzeug.utils import secure_filename
from werkzeug.exceptions import RequestEntityTooLarge
import os
import json
import sqlite3
import base64
import datetime
import secrets
import bcrypt
import numpy as np
import cv2
from PIL import Image
import io
try:
    from ultralytics import YOLO
except ImportError:
    YOLO = None

app = Flask(__name__)
CORS(app)
app.secret_key = secrets.token_hex(32)

# Configuration
UPLOAD_FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'uploads')
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg'}
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB max file size

# Database setup
def get_db():
    db = sqlite3.connect('database/pcb_vision.db')
    db.row_factory = sqlite3.Row
    return db

def init_db():
    os.makedirs('database', exist_ok=True)
    db = get_db()
    db.executescript('''
        CREATE TABLE IF NOT EXISTS admin_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            password TEXT
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            email TEXT UNIQUE,
            password TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY,
            notifications BOOLEAN DEFAULT 1,
            security BOOLEAN DEFAULT 1,
            data_management BOOLEAN DEFAULT 1,
            sensitivity INTEGER DEFAULT 50,
            auto_save BOOLEAN DEFAULT 0,
            model_type TEXT DEFAULT 'gemini-3-flash'
        );

        CREATE TABLE IF NOT EXISTS prediction_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            image_filename TEXT NOT NULL,
            image_path TEXT NOT NULL,
            original_filename TEXT,
            status TEXT NOT NULL,
            defect_type TEXT,
            confidence REAL,
            normal_percentage REAL,
            defected_percentage REAL,
            severity TEXT,
            explanation TEXT,
            suggested_solution TEXT,
            bounding_boxes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            image_data TEXT,
            result_json TEXT,
            status TEXT,
            defect_type TEXT,
            confidence REAL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS support_queries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            email TEXT,
            subject TEXT,
            message TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    ''')

    # Initialize default data
    db.execute("INSERT OR IGNORE INTO settings (id) VALUES (1)")
    db.execute("INSERT OR IGNORE INTO admin_users (username, password) VALUES (?, ?)", ("admin", "admin123"))
    db.commit()
    db.close()

# Initialize database on startup
init_db()

# Utility helpers

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def save_uploaded_image(file_storage=None, base64_image=None, mime_type='image/jpeg'):
    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

    if file_storage is not None and file_storage.filename:
        # Validate file extension
        if not allowed_file(file_storage.filename):
            raise ValueError('Unsupported file type')

        # Secure the filename
        original_filename = secure_filename(file_storage.filename)
        ext = original_filename.rsplit('.', 1)[1].lower() if '.' in original_filename else 'jpg'
        filename = f"{uuid4().hex}_{original_filename}"

        file_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)

        # Save the file
        file_storage.save(file_path)

        # Validate it's a valid image
        try:
            with Image.open(file_path) as img:
                img.verify()  # Verify it's a valid image
        except Exception:
            os.remove(file_path)  # Remove invalid file
            raise ValueError('Invalid image file')

        return filename

    if base64_image:
        if mime_type and '/' in mime_type:
            ext = mime_type.split('/')[-1].lower()
            ext = 'jpg' if ext in ['jpeg', 'jpg'] else 'png'
        else:
            ext = 'jpg'

        filename = f"pcb_{uuid4().hex}.{ext}"
        file_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        with open(file_path, 'wb') as f:
            f.write(base64.b64decode(base64_image))
        return filename

    raise ValueError('No image provided to save')


def get_saved_image_path(filename):
    if not filename:
        return None

    safe_filename = secure_filename(filename)
    image_path = os.path.join(app.config['UPLOAD_FOLDER'], safe_filename)
    return image_path if os.path.exists(image_path) else None

# Proper PCB defect class mapping from YOLO model
PCB_DEFECT_CLASSES = {
    0: "Mouse Bite",
    1: "Spur",
    2: "Missing Hole",
    3: "Short",
    4: "Open Circuit",
    5: "Spurious Copper"
}

# Reverse mapping for easy lookup
CLASS_NAME_TO_INDEX = {v: k for k, v in PCB_DEFECT_CLASSES.items()}

# Defect details mapping
DEFECT_DETAILS = {
    "Mouse Bite": {
        "what": "Edge of board has an incomplete or missing board profile cut-out (mouse bite).",
        "why": "Improper routing or tool path error during depanelization.",
        "impact": "Causes assembly fit issues and may cause fixture misalignment.",
        "solution": "Rework panelization process to ensure edge tabs are properly separated; reject defective board if machining error introduced mechanical stress."
    },
    "Spur": {
        "what": "Excess copper protrusion that creates a potential leak path.",
        "why": "Leftover from over-etching or poor photoresist removal.",
        "impact": "Can lead to signal interference or inadvertent shorts.",
        "solution": "Trim spur with micro tooling, then perform continuity and isolation check."
    },
    "Missing Hole": {
        "what": "A required plated through-hole or via is absent or partially drilled.",
        "why": "Drilling process failure, bad tooling, or layout inaccuracies.",
        "impact": "Reduces layer-to-layer signal integrity and may break required traces in multilayer boards.",
        "solution": "Confirm board fabrication data and reject the board if hole is absent; use an alternative from a verified lot and update PCB manufacturer."
    },
    "Short": {
        "what": "Unintended electrical connection between two nets or nodes.",
        "why": "Solder bridging, conductive debris, or layout spacing violation.",
        "impact": "Can cause high current draw, component damage, or system failure.",
        "solution": "Remove bridge using solder wick; clean the board and retest under low voltage."
    },
    "Open Circuit": {
        "what": "A trace or connection is interrupted, preventing current flow.",
        "why": "Due to broken copper, poor etch, or accidental scratching during handling.",
        "impact": "Component or circuit section becomes non-functional.",
        "solution": "Repair with wire jumper or re-route trace; inspect rest of board for similar open points."
    },
    "Spurious Copper": {
        "what": "Unintended copper features from deposition or etching defects.",
        "why": "Manufacturing residue from process chemicals or mask misalignment.",
        "impact": "Risk of leakage current or short circuits under stress.",
        "solution": "Clean and inspect board thoroughly; if excess copper is widespread, reject the batch."
    }
}

def get_defect_detail(defect_type):
    return DEFECT_DETAILS.get(defect_type, {
        "what": "An unspecified defect has been detected.",
        "why": "Potential material or process deviation in manufacturing.",
        "impact": "Could affect electrical function depending on location and severity.",
        "solution": "Perform manual inspection and repair with standard PCB rework procedures."
    })

def save_history_record(user_id, image_filename, original_filename, image_path, prediction_result):
    """Save prediction result to database with proper schema"""
    db = get_db()
    try:
        cursor = db.execute('''
            INSERT INTO prediction_history 
            (user_id, image_filename, image_path, original_filename, status, defect_type, 
             confidence, normal_percentage, defected_percentage, severity, explanation, 
             suggested_solution, bounding_boxes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', (
            user_id,
            image_filename,
            image_path,
            original_filename,
            prediction_result.get('status'),
            prediction_result.get('defectType'),
            prediction_result.get('confidence'),
            prediction_result.get('normalPercentage'),
            prediction_result.get('defectedPercentage'),
            prediction_result.get('severity'),
            prediction_result.get('explanation'),
            prediction_result.get('suggestedSolution'),
            json.dumps(prediction_result.get('boundingBoxes', []))
        ))
        db.commit()
        return cursor.lastrowid
    finally:
        db.close()

def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'success': False, 'message': 'Not authenticated'}), 401
        return f(*args, **kwargs)
    return wrapper

DETECTION_MODEL = None
DETECTION_MODEL_PATH = None


def find_local_model_path():
    """Find the PCB defect model in dataset/models directory"""
    model_dir = os.path.join(os.path.dirname(__file__), 'dataset', 'models')
    
    # Prioritize .pt files
    if os.path.exists(os.path.join(model_dir, 'pcb_defect_model.pt')):
        return os.path.join(model_dir, 'pcb_defect_model.pt')
    
    candidates = ['pcb_defect_model.onnx', 'pcb_defect_model.bin', 'pcb_defect_model.h5']

    for candidate in candidates:
        full_path = os.path.join(model_dir, candidate)
        if os.path.exists(full_path):
            return full_path

    if os.path.exists(model_dir):
        files = [f for f in os.listdir(model_dir) if f.endswith(('.pt', '.onnx', '.bin', '.h5'))]
        if files:
            return os.path.join(model_dir, files[0])

    return None


def load_detection_model():
    """Load YOLO model for PCB defect detection"""
    global DETECTION_MODEL, DETECTION_MODEL_PATH
    if DETECTION_MODEL is not None:
        return DETECTION_MODEL

    model_path = find_local_model_path()
    if not model_path:
        print(f"No model found in dataset/models directory")
        return None

    if YOLO is None:
        print('Ultralytics YOLO is not installed')
        return None

    try:
        print(f"Loading model from: {model_path}")
        DETECTION_MODEL = YOLO(model_path)
        DETECTION_MODEL_PATH = model_path
        print(f"Model loaded successfully. Classes: {DETECTION_MODEL.names}")
        return DETECTION_MODEL
    except Exception as e:
        print(f'Error loading detection model: {e}')
        DETECTION_MODEL = None
        return None


def preprocess_image(image_path):
    """Preprocess PCB image for model prediction"""
    # Read image
    image = cv2.imread(image_path)
    if image is None:
        raise ValueError("Could not read image file")
    
    # Convert BGR to RGB for processing
    image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    
    # Get image dimensions
    height, width = image_rgb.shape[:2]
    
    # Resize to standard size (640x640 is typical for YOLO)
    max_dim = max(height, width)
    scale = 640 / max_dim
    new_width = int(width * scale)
    new_height = int(height * scale)
    
    resized = cv2.resize(image_rgb, (new_width, new_height), interpolation=cv2.INTER_LINEAR)
    
    # Pad to 640x640
    top = (640 - new_height) // 2
    bottom = 640 - new_height - top
    left = (640 - new_width) // 2
    right = 640 - new_width - left
    
    padded = cv2.copyMakeBorder(resized, top, bottom, left, right, 
                                cv2.BORDER_CONSTANT, value=(114, 114, 114))
    
    return image, padded, scale, (top, bottom, left, right)


def run_model_prediction(file_path):
    """Run YOLO model prediction on PCB image and return structured result"""
    try:
        # Preprocess image
        original_image, processed_image, scale, padding = preprocess_image(file_path)
        
        # Load model
        model = load_detection_model()
        if model is None:
            raise Exception('YOLO model not available - cannot run detection')
        
        # Run prediction
        results = model.predict(processed_image, conf=0.25, imgsz=640, verbose=False)
        
        boxes = []
        if results and len(results) > 0:
            result = results[0]
            if hasattr(result, 'boxes') and result.boxes is not None:
                xyxy = result.boxes.xyxy.cpu().numpy()
                confs = result.boxes.conf.cpu().numpy()
                classes = result.boxes.cls.cpu().numpy()
                
                orig_height, orig_width = original_image.shape[:2]
                top_pad, bottom_pad, left_pad, right_pad = padding
                
                for idx in range(len(xyxy)):
                    # Get coordinates in processed image
                    x1, y1, x2, y2 = xyxy[idx]
                    
                    # Remove padding
                    x1 = max(0, x1 - left_pad)
                    y1 = max(0, y1 - top_pad)
                    x2 = min(640 - left_pad - right_pad, x2 - left_pad)
                    y2 = min(640 - top_pad - bottom_pad, y2 - top_pad)
                    
                    # Scale back to original image size
                    x1_orig = x1 / scale
                    y1_orig = y1 / scale
                    x2_orig = x2 / scale
                    y2_orig = y2 / scale
                    
                    # Ensure within bounds
                    x1_orig = max(0, min(orig_width, x1_orig))
                    y1_orig = max(0, min(orig_height, y1_orig))
                    x2_orig = max(0, min(orig_width, x2_orig))
                    y2_orig = max(0, min(orig_height, y2_orig))
                    
                    confidence = float(confs[idx])
                    class_idx = int(classes[idx])
                    class_name = PCB_DEFECT_CLASSES.get(class_idx, f"Unknown_{class_idx}")
                    
                    # Convert to percentages for frontend
                    boxes.append({
                        'xmin': round((x1_orig / orig_width) * 100, 2),
                        'ymin': round((y1_orig / orig_height) * 100, 2),
                        'xmax': round((x2_orig / orig_width) * 100, 2),
                        'ymax': round((y2_orig / orig_height) * 100, 2),
                        'label': class_name,
                        'confidence': round(confidence * 100, 2)
                    })
        
        # Determine overall status
        if len(boxes) == 0:
            # No detections - PCB is normal
            return {
                'status': 'Normal',
                'defectType': None,
                'confidence': 95.0,
                'normalPercentage': 95.0,
                'defectedPercentage': 5.0,
                'severity': 'Low',
                'explanation': 'No defects detected. PCB appears within normal manufacturing tolerance.',
                'suggestedSolution': 'PCB is ready for assembly.',
                'boundingBoxes': []
            }
        
        # Sort by confidence and get primary defect
        boxes.sort(key=lambda x: x['confidence'], reverse=True)
        primary_box = boxes[0]
        
        defect_type = primary_box['label']
        confidence = primary_box['confidence']
        defect_pct = confidence
        normal_pct = 100.0 - confidence
        
        # Determine severity
        if confidence >= 80:
            severity = 'High'
        elif confidence >= 60:
            severity = 'Medium'
        else:
            severity = 'Low'
        
        # Get defect details
        detail = get_defect_detail(defect_type)
        
        explanation = f'Defect detected: {defect_type}. {detail["what"]} Why: {detail["why"]} Impact: {detail["impact"]}'
        suggested_solution = f'Severity: {severity}. {detail["solution"]}'
        
        return {
            'status': 'Defected',
            'defectType': defect_type,
            'confidence': round(confidence, 2),
            'normalPercentage': round(normal_pct, 2),
            'defectedPercentage': round(defect_pct, 2),
            'severity': severity,
            'explanation': explanation,
            'explanation_what': detail["what"],
            'explanation_why': detail["why"],
            'explanation_impact': detail["impact"],
            'suggestedSolution': suggested_solution,
            'boundingBoxes': boxes
        }
        
    except Exception as e:
        print(f'Model prediction error: {e}')
        # Return error but don't fail completely
        return {
            'status': 'Invalid',
            'defectType': None,
            'confidence': 0,
            'normalPercentage': 0,
            'defectedPercentage': 0,
            'severity': 'Low',
            'explanation': f'Error during prediction: {str(e)}',
            'suggestedSolution': 'Unable to process image. Please try again.',
            'boundingBoxes': [],
            'error': str(e)
        }

# Routes
@app.route('/')
def index():
    if 'user_id' in session:
        return render_template('index.html')
    return redirect(url_for('login'))

@app.route('/login')
def login():
    if 'user_id' in session:
        return redirect(url_for('index'))
    return render_template('login.html')

@app.route('/register')
def register():
    if 'user_id' in session:
        return redirect(url_for('index'))
    return render_template('register.html')

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))

@app.route('/api/health')
def health():
    return jsonify({'status': 'ok', 'message': 'PCB Vision Backend is running'})

@app.route('/api/auth/register', methods=['POST'])
def api_register():
    data = request.get_json()
    name = data.get('name')
    email = data.get('email')
    password = data.get('password')

    if not all([name, email, password]):
        return jsonify({'success': False, 'message': 'Name, email and password are required'}), 400

    if len(password) < 6:
        return jsonify({'success': False, 'message': 'Password must be at least 6 characters long'}), 400

    db = get_db()
    try:
        existing = db.execute('SELECT id FROM users WHERE email = ?', (email,)).fetchone()
        if existing:
            return jsonify({'success': False, 'message': 'Email already registered'}), 400

        hashed_password = bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt())
        db.execute('INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
                  (name, email, hashed_password.decode('utf-8')))
        db.commit()

        user = db.execute('SELECT id, name, email FROM users WHERE email = ?', (email,)).fetchone()

        # Set session
        session['user_id'] = user['id']
        session['user_name'] = user['name']
        session['user_email'] = user['email']

        return jsonify({'success': True, 'user': dict(user)})
    except Exception as e:
        print(f'Register error: {e}')
        return jsonify({'success': False, 'message': 'Registration failed'}), 500
    finally:
        db.close()

@app.route('/api/auth/login', methods=['POST'])
def api_login():
    data = request.get_json()
    email = data.get('email')
    password = data.get('password')

    if not all([email, password]):
        return jsonify({'success': False, 'message': 'Email and password are required'}), 400

    db = get_db()
    try:
        # First try regular users table
        user_record = db.execute('SELECT id, name, email, password FROM users WHERE email = ?',
                                (email,)).fetchone()

        # If not found in users, try admin_users (for backward compatibility)
        if not user_record:
            admin_record = db.execute('SELECT id, username, password FROM admin_users WHERE username = ?',
                                     (email,)).fetchone()
            if admin_record:
                # Convert admin record to user format (plain text password for admin)
                if admin_record['password'] == password:  # Plain text check for admin
                    user_record = {
                        'id': admin_record['id'],
                        'name': admin_record['username'],
                        'email': admin_record['username'],
                        'password': admin_record['password'],
                        'is_admin': True
                    }
                else:
                    return jsonify({'success': False, 'message': 'Invalid email or password'}), 401

        if not user_record:
            return jsonify({'success': False, 'message': 'Invalid email or password'}), 401

        # For regular users, check bcrypt password
        if 'password' in user_record and not user_record.get('is_admin', False):
            if not bcrypt.checkpw(password.encode('utf-8'), user_record['password'].encode('utf-8')):
                return jsonify({'success': False, 'message': 'Invalid email or password'}), 401

        # Set session
        session['user_id'] = user_record['id']
        session['user_name'] = user_record['name']
        session['user_email'] = user_record['email']

        user = {'id': user_record['id'], 'name': user_record['name'], 'email': user_record['email']}

        return jsonify({'success': True, 'user': user})
    except Exception as e:
        print(f'Login error: {e}')
        return jsonify({'success': False, 'message': 'Login failed'}), 500
    finally:
        db.close()

@app.route('/api/auth/me', methods=['GET'])
def api_me():
    if 'user_id' not in session:
        return jsonify({'success': False, 'message': 'Not authenticated'}), 401

    user = {
        'id': session['user_id'],
        'name': session['user_name'],
        'email': session['user_email']
    }
    return jsonify({'success': True, 'user': user})

@app.route('/api/upload', methods=['POST'])
@login_required
def api_upload():
    try:
        # Check if file is in request
        if 'file' not in request.files:
            return jsonify({'success': False, 'message': 'No file part in the request.'}), 400

        file = request.files['file']
        if file.filename == '':
            return jsonify({'success': False, 'message': 'No file selected for upload.'}), 400

        # Check file extension
        if not allowed_file(file.filename):
            return jsonify({'success': False, 'message': 'Unsupported file type. Only JPG, JPEG, and PNG are allowed.'}), 400

        # Save the uploaded image
        filename = save_uploaded_image(file_storage=file)

        # Generate image URL
        image_url = url_for('uploaded_file', filename=filename, _external=True)

        return jsonify({
            'success': True,
            'filename': filename,
            'image_url': image_url
        }), 200

    except RequestEntityTooLarge:
        return jsonify({'success': False, 'message': 'File too large. Maximum file size is 16MB.'}), 413
    except ValueError as e:
        app.logger.warning(f'Upload validation error: {e}')
        return jsonify({'success': False, 'message': str(e)}), 400
    except Exception as e:
        app.logger.error(f'Unexpected upload error: {e}')
        return jsonify({'success': False, 'message': 'An unexpected error occurred during upload.'}), 500

@app.route('/api/predict', methods=['POST'])
@login_required
def api_predict():
    try:
        uploaded_file = request.files.get('file')
        filename = None
        original_filename = None
        image_path = None

        if uploaded_file and uploaded_file.filename:
            if not allowed_file(uploaded_file.filename):
                return jsonify({'success': False, 'message': 'Unsupported file type.'}), 400

            filename = save_uploaded_image(file_storage=uploaded_file)
            original_filename = uploaded_file.filename
            image_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        else:
            data = request.get_json(silent=True) or {}
            filename = data.get('filename') or data.get('uploaded_filename')
            original_filename = data.get('original_filename') or filename
            image_path = get_saved_image_path(filename)
            if not image_path:
                return jsonify({'success': False, 'message': 'Uploaded image not found or missing filename.'}), 400

        # Run model prediction
        prediction = run_model_prediction(image_path)

        history_id = save_history_record(
            user_id=session['user_id'],
            image_filename=filename,
            original_filename=original_filename,
            image_path=image_path,
            prediction_result=prediction
        )

        image_url = url_for('uploaded_file', filename=filename)

        response = {
            'success': True,
            'history_id': history_id,
            'image_url': image_url,
            'filename': filename,
            'status': prediction.get('status'),
            'defectType': prediction.get('defectType'),
            'confidence': prediction.get('confidence'),
            'normalPercentage': prediction.get('normalPercentage'),
            'defectedPercentage': prediction.get('defectedPercentage'),
            'severity': prediction.get('severity'),
            'explanation': prediction.get('explanation'),
            'suggestedSolution': prediction.get('suggestedSolution'),
            'boundingBoxes': prediction.get('boundingBoxes', [])
        }

        return jsonify(response)
    except Exception as e:
        print(f'Prediction error: {e}')
        return jsonify({'success': False, 'message': f'Prediction failed: {str(e)}'}), 500

@app.route('/api/history', methods=['GET'])
@login_required
def api_history():
    user_id = session['user_id']
    db = get_db()
    try:
        history = db.execute('''
            SELECT id, image_filename, image_path, original_filename, status, defect_type, 
                   confidence, normal_percentage, defected_percentage, severity, 
                   explanation, suggested_solution, bounding_boxes, created_at
            FROM prediction_history 
            WHERE user_id = ? 
            ORDER BY created_at DESC
            LIMIT 100
        ''', (user_id,)).fetchall()

        result = []
        for h in history:
            try:
                bounding_boxes = json.loads(h['bounding_boxes']) if h['bounding_boxes'] else []
            except:
                bounding_boxes = []
                
            result.append({
                'id': h['id'],
                'image_filename': h['image_filename'],
                'image_path': h['image_path'],
                'original_filename': h['original_filename'],
                'status': h['status'],
                'defectType': h['defect_type'],
                'confidence': h['confidence'],
                'normalPercentage': h['normal_percentage'],
                'defectedPercentage': h['defected_percentage'],
                'severity': h['severity'],
                'explanation': h['explanation'],
                'suggestedSolution': h['suggested_solution'],
                'boundingBoxes': bounding_boxes,
                'created_at': h['created_at'],
                'image_url': url_for('uploaded_file', filename=h['image_filename'], _external=True)
            })

        return jsonify(result)
    except Exception as e:
        print(f'History fetch error: {e}')
        return jsonify({'success': False, 'message': 'Failed to fetch history'}), 500
    finally:
        db.close()

@app.route('/api/history/<int:history_id>', methods=['DELETE'])
@login_required
def api_history_delete(history_id):
    user_id = session['user_id']
    db = get_db()
    try:
        # Check ownership
        record = db.execute(
            'SELECT user_id, image_filename FROM prediction_history WHERE id = ?', 
            (history_id,)
        ).fetchone()
        
        if not record or record['user_id'] != user_id:
            return jsonify({'success': False, 'message': 'Not authorized'}), 403

        # Delete image file
        try:
            image_path = os.path.join(app.config['UPLOAD_FOLDER'], record['image_filename'])
            if os.path.exists(image_path):
                os.remove(image_path)
        except:
            pass

        # Delete database record
        db.execute('DELETE FROM prediction_history WHERE id = ?', (history_id,))
        db.commit()
        
        return jsonify({'success': True, 'message': 'Record deleted'})
    except Exception as e:
        print(f'History delete error: {e}')
        return jsonify({'success': False, 'message': 'Failed to delete record'}), 500
    finally:
        db.close()

@app.route('/api/stats', methods=['GET'])
@login_required
def api_stats():
    user_id = session['user_id']
    db = get_db()
    try:
        # Total predictions
        total = db.execute(
            'SELECT COUNT(*) as count FROM prediction_history WHERE user_id = ?',
            (user_id,)
        ).fetchone()['count']
        
        # Normal vs Defected
        normal = db.execute(
            'SELECT COUNT(*) as count FROM prediction_history WHERE user_id = ? AND status = "Normal"',
            (user_id,)
        ).fetchone()['count']
        
        defected = db.execute(
            'SELECT COUNT(*) as count FROM prediction_history WHERE user_id = ? AND status = "Defected"',
            (user_id,)
        ).fetchone()['count']
        
        # Defect type distribution
        defect_types = db.execute('''
            SELECT defect_type as name, COUNT(*) as value
            FROM prediction_history
            WHERE user_id = ? AND status = "Defected" AND defect_type IS NOT NULL
            GROUP BY defect_type
            ORDER BY value DESC
        ''', (user_id,)).fetchall()
        
        # Monthly trend (last 12 months)
        monthly_trend = db.execute('''
            SELECT strftime('%Y-%m', created_at) as month, COUNT(*) as count, 
                   SUM(CASE WHEN status = "Defected" THEN 1 ELSE 0 END) as defected_count
            FROM prediction_history
            WHERE user_id = ?
            GROUP BY month
            ORDER BY month DESC
            LIMIT 12
        ''', (user_id,)).fetchall()
        
        # Accuracy (if we have predictions)
        accuracy = 0
        if total > 0:
            high_confidence_correct = db.execute('''
                SELECT COUNT(*) as count 
                FROM prediction_history 
                WHERE user_id = ? AND confidence >= 80
            ''', (user_id,)).fetchone()['count']
            accuracy = round((high_confidence_correct / max(1, total)) * 100, 2)
        
        # Recent predictions
        recent = db.execute('''
            SELECT id, status, defect_type, confidence, created_at
            FROM prediction_history
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 5
        ''', (user_id,)).fetchall()
        
        return jsonify({
            'total': total,
            'normal': normal,
            'defected': defected,
            'accuracy': accuracy,
            'defect_types': [{'name': dt['name'], 'value': dt['value']} for dt in defect_types],
            'monthly_trend': [
                {
                    'month': mt['month'],
                    'count': mt['count'],
                    'defected_count': mt['defected_count']
                } for mt in monthly_trend
            ],
            'recentPredictions': [
                {
                    'id': r['id'],
                    'status': r['status'],
                    'defect_type': r['defect_type'],
                    'confidence': r['confidence'],
                    'created_at': r['created_at']
                } for r in recent
            ]
        })
    except Exception as e:
        print(f'Stats error: {e}')
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'message': 'Failed to fetch stats'}), 500
    finally:
        db.close()

@app.route('/api/settings', methods=['GET'])
@login_required
def api_settings():
    db = get_db()
    try:
        settings = db.execute('SELECT * FROM settings WHERE id = 1').fetchone()
        return jsonify(dict(settings))
    except Exception as e:
        print(f'Settings fetch error: {e}')
        return jsonify({'success': False, 'message': 'Failed to fetch settings'}), 500
    finally:
        db.close()

@app.route('/api/settings', methods=['POST'])
@login_required
def api_settings_post():
    data = request.get_json()
    db = get_db()
    try:
        db.execute('''
            UPDATE settings
            SET notifications = ?, security = ?, data_management = ?, sensitivity = ?, auto_save = ?, model_type = ?
            WHERE id = 1
        ''', (
            1 if data.get('notifications') else 0,
            1 if data.get('security') else 0,
            1 if data.get('data_management') else 0,
            data.get('sensitivity', 50),
            1 if data.get('auto_save') else 0,
            data.get('model_type', 'gemini-3-flash')
        ))
        db.commit()
        return jsonify({'success': True})
    except Exception as e:
        print(f'Settings update error: {e}')
        return jsonify({'success': False, 'message': 'Failed to update settings'}), 500
    finally:
        db.close()

@app.route('/api/support', methods=['POST'])
def api_support():
    data = request.get_json()
    name = data.get('name')
    email = data.get('email')
    subject = data.get('subject')
    message = data.get('message')

    db = get_db()
    try:
        db.execute('INSERT INTO support_queries (name, email, subject, message) VALUES (?, ?, ?, ?)',
                  (name, email, subject, message))
        db.commit()
        return jsonify({'success': True})
    except Exception as e:
        print(f'Support error: {e}')
        return jsonify({'success': False, 'message': 'Failed to process support request'}), 500
    finally:
        db.close()

@app.route('/uploads/<path:filename>')
def uploaded_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

@app.route('/static/<path:filename>')
def static_files(filename):
    return send_from_directory('static', filename)

if __name__ == '__main__':
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)
    app.run(debug=True, host='0.0.0.0', port=5000)